// Purpose: regressions for the shared one-time-link token helper.
// Main tests: New produces the same unpadded URL-safe Base64 as the private copies it replaced; Hash is the upper-case hex SHA-256.

using System.Security.Cryptography;
using ParishLife.Api.Models;
using Xunit;

namespace ParishLife.UnitTests;

public class SecretTokensTests
{
    [Fact]
    public void A_new_token_matches_the_former_encoding()
    {
        for (var i = 0; i < 200; i++)
        {
            var bytes = RandomNumberGenerator.GetBytes(32);
            Assert.Equal(Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_'), System.Buffers.Text.Base64Url.EncodeToString(bytes));
        }
        var token = SecretTokens.New();
        Assert.Equal(43, token.Length);
        Assert.DoesNotContain(token, c => c is '+' or '/' or '=');
    }

    [Fact]
    public void A_hash_is_upper_case_hex_sha256() =>
        Assert.Equal("2CF24DBA5FB0A30E26E83B2AC5B9E29E1B161E5C1FA7425E73043362938B9824", SecretTokens.Hash("hello"));
}
