// Purpose: private appointment evidence (owner, 2 December 2026): the person appointing says whether the appointment was made verbally,
// by a document, or both, and attaches the document (a PDF, JPEG or PNG checked by its content, up to 10 MB) instead of typing an
// evidence reference. Only those who appoint in the archdiocese (its seated bishop, or a super admin, with MFA) upload or open the files.
// Content is written once to the private evidence store and never deleted here.
// Main functions: UploadAsync, DownloadAsync and DescribeAsync (turns the evidence choice into the stored evidence text, checking the file).

using System.Security.Cryptography;
using ParishLife.Api.Authorization;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Files;

namespace ParishLife.Api.Services.Organizations;

public class AppointmentEvidenceService(IRecordTransactions records, IEvidenceStore store, IArchdioceseAuthority bishops, ICurrentActor actor,
    TimeProvider clock)
{
    private static string Key(string id) => "appointmentEvidence:" + id;
    private static DomainException Missing() => new("resource_not_found", "The evidence file is unavailable.", FailureKind.NotFound);

    public async Task<AppointmentEvidenceDto> UploadAsync(string archdioceseId, Guid operationId, string fileName, string declaredType, byte[] content,
        CancellationToken ct)
    {
        await bishops.RequireBishopAsync(archdioceseId, ct);
        if (content.Length == 0 || content.Length > EvidenceService.MaximumBytes)
            throw new DomainException("invalid_file", "Files must be between 1 byte and 10 MB.");
        var type = EvidenceService.Detect(content);
        if (type is null || type != declaredType)
            throw new DomainException("invalid_file", "Upload a PDF, JPEG or PNG file whose content matches its type.");
        var digest = Convert.ToHexString(SHA256.HashData(content));
        var scope = StaffAppointmentAccess.Scope(archdioceseId, null);
        var op = actor.CreateOperation(operationId, new { archdioceseId, fileName, declaredType, size = content.Length, digest }, clock,
            "appointment-evidence:v1:" + archdioceseId);
        if (await records.ReplayAsync<CommandResult>(scope, op, ct) is { } prior)
            return Project((await ReadAsync(archdioceseId, prior.Id, ct)).Value);
        var file = new AppointmentEvidenceFile
        {
            Id = op.Id, ArchdioceseId = archdioceseId, FileName = Guard.Text(Path.GetFileName(fileName), "File name", 200), ContentType = type,
            Size = content.Length, Sha256 = digest, StoragePath = "appointment-evidence/" + archdioceseId + "/" + op.Id,
            UploadedBy = actor.AccountId, UploadedAt = op.At
        };
        // Complete content first; the metadata commits only after it exists, and the authority is checked again after the I/O.
        await store.PutAsync(file.StoragePath, content, type, ct);
        await bishops.RequireBishopAsync(archdioceseId, ct);
        await records.CommitAsync(scope, op, "appointment_evidence.upload", file.Id,
            [RecordChange.Create(Key(file.Id), "appointmentEvidence", file)], new CommandResult { Id = file.Id, Status = "Stored" }, ct);
        return Project(file);
    }

    public async Task<(byte[] Content, string ContentType, string FileName)> DownloadAsync(string archdioceseId, string id, CancellationToken ct)
    {
        await bishops.RequireBishopAsync(archdioceseId, ct);
        var file = (await ReadAsync(archdioceseId, id, ct)).Value;
        var content = await store.OpenAsync(file.StoragePath, ct) ?? throw Missing();
        if (content.Length != file.Size || !string.Equals(Convert.ToHexString(SHA256.HashData(content)), file.Sha256, StringComparison.Ordinal))
            throw new DomainException("evidence_integrity_unavailable", "The stored file failed its integrity check; operator recovery is required.", FailureKind.Unavailable);
        return (content, file.ContentType, file.FileName);
    }

    // The evidence text stored on the appointment. Without a choice, the typed reference is kept as before (older clients);
    // Verbal needs no file; Document and Both name a file uploaded to this archdiocese.
    public async Task<string> DescribeAsync(string archdioceseId, AppointmentEvidenceKind? kind, Guid? fileId, string? reference, CancellationToken ct)
    {
        if (kind is null)
        {
            if (fileId is not null)
                throw new DomainException("invalid_evidence", "Choose Document or Both to attach a file.");
            return Guard.Text(reference, "Actual appointment evidence", 500);
        }
        if (!Enum.IsDefined(kind.Value))
            throw new DomainException("invalid_evidence", "Choose Verbal, Document or Both as the evidence.");
        if (kind == AppointmentEvidenceKind.Verbal)
        {
            if (fileId is not null)
                throw new DomainException("invalid_evidence", "A verbal appointment has no attached file; choose Both to attach one.");
            return "Verbal";
        }
        if (fileId is null)
            throw new DomainException("invalid_evidence", "Attach the appointment document.");
        var file = (await ReadAsync(archdioceseId, Guard.Id(fileId.Value), ct)).Value;
        return (kind == AppointmentEvidenceKind.Both ? "Verbal and document: " : "Document: ") + file.FileName + " (file " + file.Id + ")";
    }

    private async Task<Versioned<AppointmentEvidenceFile>> ReadAsync(string archdioceseId, string id, CancellationToken ct)
        => await records.ReadAsync<AppointmentEvidenceFile>(StaffAppointmentAccess.Scope(archdioceseId, null), Key(id), ct) is { } row
            && row.Value.Id == id && row.Value.ArchdioceseId == archdioceseId ? row : throw Missing();

    private static AppointmentEvidenceDto Project(AppointmentEvidenceFile file) => new()
    {
        Id = file.Id, FileName = file.FileName, ContentType = file.ContentType, Size = file.Size, UploadedAt = file.UploadedAt
    };
}
