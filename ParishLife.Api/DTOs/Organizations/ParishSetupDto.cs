// Purpose: how far a church's setup has come, one yes/no per step, for the green/red checklist of "Set up this church".
// Main members: Verified, Placed (under an archdiocese), Modules (current coverage), Location, Published (public page), Priest (an
// accepted priest appointment), PriestInCharge (control handed to that priest), OfficeAccess (a helper has office access; 2 December 2026),
// Ministries, Parishioners, and Complete (all of them but OfficeAccess, which a small church may not need).

namespace ParishLife.Api.DTOs.Organizations;

public class ParishSetupDto
{
    public bool Verified { get; set; }

    public bool Placed { get; set; }

    public bool Modules { get; set; }

    public bool Location { get; set; }

    public bool Published { get; set; }

    public bool Priest { get; set; }

    public bool PriestInCharge { get; set; }

    // someone besides the church's controlling owner holds current office access (a grant): a secretary, treasurer or other helper
    public bool OfficeAccess { get; set; }

    public bool Ministries { get; set; }

    public bool Parishioners { get; set; }

    public bool Complete { get; set; }
}
