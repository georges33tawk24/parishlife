// Purpose: how an appointment was evidenced (owner, 2 December 2026): said in person, a document, or both.
// Main members: Verbal, Document, Both; Document and Both name an uploaded private evidence file.

namespace ParishLife.Api.Models.Enums;

public enum AppointmentEvidenceKind
{
    Verbal = 1,
    Document = 2,
    Both = 3
}
