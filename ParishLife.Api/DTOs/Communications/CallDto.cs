// Purpose: returns a placed call: its id and whether the other person had the portal open (it rings only there).
// Main members: Id, Ringing, and Pushed (the other person's ParishLife was closed: their devices were rung through push).

namespace ParishLife.Api.DTOs.Communications;

public class CallDto
{
    public string Id { get; set; } = string.Empty;

    public bool Ringing { get; set; }

    public bool Pushed { get; set; }
}
