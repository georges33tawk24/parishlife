// Purpose: the one-time links' secret tokens (invitations, staff appointments, request claims): how one is made and how it is stored.
// Main functions: New returns 32 random bytes as unpadded URL-safe Base64; Hash returns the upper-case hexadecimal SHA-256 of the token's
// UTF-8 bytes, so a stored row never holds the token itself (both unchanged from the private copies they replace).

using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;

namespace ParishLife.Api.Models;

public static class SecretTokens
{
    public static string New() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));

    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
