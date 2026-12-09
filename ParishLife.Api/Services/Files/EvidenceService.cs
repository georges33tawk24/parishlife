// Purpose: private evidence files on request cases. The applicant and request office staff upload PDF/JPEG/PNG files (checked by content,
// up to 10 MB, 20 active files per case) and replace them with the earlier version kept; the applicant sees only their own uploads; office
// staff remove files with a reason. Content is written once and never deleted here; closed cases are read-only.
// A file may name the checklist item it answers. Guests holding the private tracking token upload and list only their own uploads (no download).
// Main functions: UploadAsync, GuestUploadAsync, GuestListAsync, ListAsync, DownloadAsync and RemoveAsync; StoreAsync is the shared upload core; CaseAsync preserves original parish/case versions,
// replay validation binds legacy receipts to immutable content, and download checks the committed size/hash.

using System.Security.Cryptography;
using ParishLife.Api.DTOs.Files;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;
using ParishLife.Api.Services.Ministries;
using ParishLife.Api.Services.Requests;

namespace ParishLife.Api.Services.Files;

public class EvidenceService(IRecordTransactions records, IEvidenceStore store, IParishAccess access, MinistryAccess own, ICurrentActor actor,
    MfaAccountAccess proof, TimeProvider clock, RequestService requests)
{
    private sealed record Uploader(string Id, string Role, bool Office);

    internal const long MaximumBytes = 10 * 1024 * 1024;
    private const int MaximumActive = 20;
    private static DomainException State(string message) => new("invalid_file_state", message, FailureKind.Conflict);

    // Office (requests.manage with MFA) or the case's own signed-in applicant; anyone else sees nothing.
    private async Task<(Versioned<ParishRequest> Case, Versioned<Parish> Root, bool Office)> CaseAsync(string parish, string request, CancellationToken ct)
    {
        var item = await records.ReadAsync<ParishRequest>(RecordScopes.Parish(parish), "request:" + request, ct);
        if (item is null || item.Value.ParishId != parish || item.Value.Id != request)
            throw DomainException.NotFound("file");
        Versioned<Parish> root;
        var office = item.Value.ApplicantAccountId != actor.AccountId;
        if (!office)
        {
            await own.PersonalAsync(ct);
            root = await own.RootAsync(parish, ct);
        }
        else
        {
            await proof.RequireMfaAsync(ct);
            root = await access.RequireAsync(parish, Permissions.RequestsManage, ct);
            if (root.Value.Status != ParishStatus.Verified) throw DomainException.NotFound("file");
        }
        await access.RequireModuleAsync(parish, "requests", ct);
        return (item, root, office);
    }

    public async Task<EvidenceFileDto> UploadAsync(string parish, string request, Guid operationId, string fileName, string declaredType, byte[] content,
        string? replaces, string? reason, CancellationToken ct, string? checklistKey = null)
    {
        var (item, root, office) = await CaseAsync(parish, request, ct);
        // Keep the v1 fingerprint unchanged: existing successful receipts must remain retryable.
        // Their file metadata and create-or-match storage bind the bytes, including interrupted staged attempts.
        // A checklist key is part of the input only when supplied, so uploads without one keep the original fingerprint.
        var op = checklistKey is null
            ? actor.CreateOperation(operationId, new { request, fileName, declaredType, size = content.Length, replaces, reason }, clock, "evidence:v1:" + request)
            : actor.CreateOperation(operationId, new { request, fileName, declaredType, size = content.Length, replaces, reason, checklistKey }, clock, "evidence:v1:" + request);
        var uploader = new Uploader(actor.AccountId, office ? "Office" : "Applicant", office);
        return await StoreAsync(parish, request, item, root, uploader, op, fileName, declaredType, content, replaces, reason, checklistKey,
            async () => { await CaseAsync(parish, request, ct); }, ct);
    }

    // Guest uploads with the private tracking token (header): the guest adds or replaces only guest uploads, sees their metadata only
    // and never downloads anything through the bearer link. The office sees them as Guest uploads.
    public async Task<EvidenceFileDto> GuestUploadAsync(string parish, string request, string? token, Guid operationId, string fileName, string declaredType,
        byte[] content, string? replaces, string? reason, string? checklistKey, CancellationToken ct)
    {
        var (item, root) = await GuestCaseAsync(parish, request, token, ct);
        var uploader = new Uploader("guest:" + request, "Guest", false);
        var op = Operation.Create(operationId, uploader.Id, new { request, fileName, declaredType, size = content.Length, replaces, reason, checklistKey }, clock,
            "evidence-guest:v1:" + request);
        return await StoreAsync(parish, request, item, root, uploader, op, fileName, declaredType, content, replaces, reason, checklistKey,
            async () => { await GuestCaseAsync(parish, request, token, ct); }, ct);
    }

    public async Task<IReadOnlyList<EvidenceFileDto>> GuestListAsync(string parish, string request, string? token, CancellationToken ct)
    {
        await GuestCaseAsync(parish, request, token, ct);
        return (await FilesAsync(parish, request, ct)).Where(f => f.Value.UploaderRole == "Guest" && f.Value.UploadedBy == "guest:" + request)
            .OrderBy(f => f.Value.UploadedAt).Select(Project).ToArray();
    }

    private async Task<(Versioned<ParishRequest> Case, Versioned<Parish> Root)> GuestCaseAsync(string parish, string request, string? token, CancellationToken ct)
    {
        var item = await requests.GuestCaseAsync(parish, request, token, ct);
        var root = await own.RootAsync(parish, ct);
        await access.RequireModuleAsync(parish, "requests", ct);
        return (item, root);
    }

    private async Task<EvidenceFileDto> StoreAsync(string parish, string request, Versioned<ParishRequest> item, Versioned<Parish> root, Uploader uploader,
        Operation op, string fileName, string declaredType, byte[] content, string? replaces, string? reason, string? checklistKey, Func<Task> recheck,
        CancellationToken ct)
    {
        if (content.Length == 0 || content.Length > MaximumBytes)
            throw new DomainException("invalid_file", "Files must be between 1 byte and 10 MB.");
        var type = Detect(content);
        if (type is null || type != declaredType)
            throw new DomainException("invalid_file", "Upload a PDF, JPEG or PNG file whose content matches its type.");
        var digest = Convert.ToHexString(SHA256.HashData(content));
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
        {
            var saved = await ReadAsync(parish, prior.Id, ct);
            if (saved.Value.RequestId != request || !uploader.Office && saved.Value.UploadedBy != uploader.Id)
                throw DomainException.NotFound("file");
            if (!Matches(saved.Value, content.Length, digest, type))
                throw new DomainException("operation_reused", "This upload operation already belongs to different file content.", FailureKind.Conflict);
            return Project(saved);
        }
        if (RequestService.Terminal.Contains(item.Value.Status))
            throw State("This case is closed; its files are read-only.");
        var name = Guard.Text(Path.GetFileName(fileName), "File name", 200);
        var active = (await FilesAsync(parish, request, ct)).Where(f => f.Value.Status == "Active").ToList();
        var changes = new List<RecordChange>();
        Versioned<EvidenceFile>? old = null;
        if (replaces is not null)
        {
            old = active.FirstOrDefault(f => f.Value.Id == replaces) ?? throw DomainException.NotFound("file");
            if (!uploader.Office && old.Value.UploadedBy != uploader.Id)
                throw DomainException.NotFound("file");
        }
        else if (active.Count >= MaximumActive)
            throw State("A case holds up to 20 active files; replace or remove one first.");
        // A file may name the checklist item it answers; the office still decides whether the item is received.
        var key = checklistKey ?? old?.Value.ChecklistKey;
        if (key is not null && !item.Value.Checklist.Any(c => c.Key == key))
            throw new DomainException("invalid_input", "Choose an item of this case's checklist.");
        var file = new EvidenceFile
        {
            Id = op.Id, ParishId = parish, RequestId = request, FileName = name, ContentType = type, Size = content.Length,
            Sha256 = digest, StoragePath = parish + "/" + op.Id, UploadedBy = uploader.Id,
            UploaderRole = uploader.Role, UploadedAt = op.At, ReplacesId = old?.Value.Id,
            Reason = old is null ? null : Guard.Text(reason, "Reason for replacing", 500), ChecklistKey = key
        };
        if (old is not null)
        {
            old.Value.Status = "Replaced";
            old.Value.ReplacedById = file.Id;
            changes.Add(RecordChange.Replace("evidenceFile:" + old.Value.Id, "evidenceFile", old.Value, old.Version));
        }
        changes.Add(RecordChange.Create("evidenceFile:" + file.Id, "evidenceFile", file));
        changes.Add(RecordChange.Replace("request:" + request, "parishRequest", item.Value, item.Version));
        changes.Add(RecordChange.ParishFence(root));
        // A complete byte-identical object must exist before metadata commits. Failures can leave private staged content;
        // retries may reuse it only after the store proves it matches. No retained evidence is overwritten or deleted.
        await store.PutAsync(file.StoragePath, content, type, ct);
        // Recheck current authority after I/O, retaining the original conditional versions rather than refreshing stale values.
        await recheck();
        await records.CommitAsync(RecordScopes.Parish(parish), op, "evidence.upload", file.Id, changes, new CommandResult { Id = file.Id, Status = file.Status }, ct);
        return Project(await ReadAsync(parish, file.Id, ct));
    }

    public async Task<IReadOnlyList<EvidenceFileDto>> ListAsync(string parish, string request, CancellationToken ct)
    {
        var (_, _, office) = await CaseAsync(parish, request, ct);
        return (await FilesAsync(parish, request, ct)).Where(f => office || f.Value.UploadedBy == actor.AccountId)
            .OrderBy(f => f.Value.UploadedAt).Select(Project).ToArray();
    }

    public async Task<(byte[] Content, string ContentType, string FileName)> DownloadAsync(string parish, string request, string id, CancellationToken ct)
    {
        var (_, _, office) = await CaseAsync(parish, request, ct);
        var file = (await ReadAsync(parish, id, ct)).Value;
        RequireAudience(file, request, office);
        if (file.Status == "Removed" && !office)
            throw DomainException.NotFound("file");
        var content = await store.OpenAsync(file.StoragePath, ct) ?? throw DomainException.NotFound("file");
        if (!Matches(file, content.Length, Convert.ToHexString(SHA256.HashData(content)), file.ContentType))
            throw new DomainException("evidence_integrity_unavailable", "The stored file failed its integrity check; operator recovery is required.", FailureKind.Unavailable);
        return (content, file.ContentType, file.FileName);
    }

    public async Task<EvidenceFileDto> RemoveAsync(string parish, string request, string id, RemoveEvidenceDto body, CancellationToken ct)
    {
        var (item, root, office) = await CaseAsync(parish, request, ct);
        if (!office)
            throw DomainException.NotFound("file");
        var file = (await ReadAsync(parish, id, ct)).Value;
        RequireAudience(file, request, office);
        var op = actor.CreateOperation(body.OperationId, body, clock, "evidence-remove:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return Project(await ReadAsync(parish, id, ct));
        if (RequestService.Terminal.Contains(item.Value.Status))
            throw State("This case is closed; its files are read-only.");
        if (file.Status != "Active")
            throw State("Only an active file of this case can be removed.");
        file.Status = "Removed";
        file.Reason = Guard.Text(body.Reason, "Reason", 500);
        await CaseAsync(parish, request, ct);
        await records.CommitAsync(RecordScopes.Parish(parish), op, "evidence.remove", id,
            [RecordChange.ParishFence(root), RecordChange.Replace("request:" + request, "parishRequest", item.Value, item.Version),
                RecordChange.Replace("evidenceFile:" + id, "evidenceFile", file, Versions.Require(body.Version))],
            new CommandResult { Id = id, Status = file.Status }, ct);
        return Project(await ReadAsync(parish, id, ct));
    }

    // Only the actual content decides the type; names and declared types are not trusted.
    internal static string? Detect(byte[] content) => content switch
    {
        [0x25, 0x50, 0x44, 0x46, 0x2D, ..] => "application/pdf",
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..] => "image/png",
        _ => null
    };

    private async Task<IReadOnlyList<Versioned<EvidenceFile>>> FilesAsync(string parish, string request, CancellationToken ct)
        => (await records.CollectAsync<EvidenceFile>(RecordScopes.Parish(parish), "evidenceFile", ct, 500, new RecordCondition { Path = "requestId", Comparison = "eq", Value = request }));

    private async Task<Versioned<EvidenceFile>> ReadAsync(string parish, string id, CancellationToken ct)
        => await records.ReadAsync<EvidenceFile>(RecordScopes.Parish(parish), "evidenceFile:" + id, ct) is { } row && row.Value.ParishId == parish && row.Value.Id == id ? row : throw DomainException.NotFound("file");

    private void RequireAudience(EvidenceFile file, string request, bool office)
    {
        if (file.RequestId != request || !office && file.UploadedBy != actor.AccountId) throw DomainException.NotFound("file");
    }

    private static bool Matches(EvidenceFile file, long size, string digest, string type)
        => file.Size == size && string.Equals(file.Sha256, digest, StringComparison.Ordinal) && file.ContentType == type;

    private static EvidenceFileDto Project(Versioned<EvidenceFile> row) => new()
    {
        Id = row.Value.Id, Version = row.Version, FileName = row.Value.FileName, ContentType = row.Value.ContentType, Size = row.Value.Size, Sha256 = row.Value.Sha256,
        UploaderRole = row.Value.UploaderRole, UploadedAt = row.Value.UploadedAt, Status = row.Value.Status, ReplacesId = row.Value.ReplacesId,
        ReplacedById = row.Value.ReplacedById, Reason = row.Value.Reason, ChecklistKey = row.Value.ChecklistKey
    };
}
