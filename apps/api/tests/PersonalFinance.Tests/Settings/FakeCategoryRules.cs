using System.Text.Json;
using System.Text.Json.Nodes;
using System.Web;
using PersonalFinance.Tests.Support;

namespace PersonalFinance.Tests.Settings;

/// <summary>
/// A stand-in for the category_rules table that applies the filters and ordering the service
/// sends, the way PostgREST does, so a test that expects "the longest keyword wins" or "another
/// type never matches" is checking the service's request and not just what the test stubbed.
/// Supports: user_id=eq, type=ilike (exact, case-insensitive), id=eq, order=keyword_length.desc
/// and the single-object Accept header.
/// </summary>
internal static class FakeCategoryRules
{
    public static object Row(int id, string keyword, string type, string category, string? flow = null, Guid? owner = null) => new
    {
        id, user_id = owner ?? TestCaller.Id, keyword, type, category, keyword_length = keyword.Length, flow,
    };

    public static Func<RecordedRequest, FakeResponse> Table(params object[] rows)
    {
        var all = rows.Select(r => JsonSerializer.SerializeToNode(r)!.AsObject()).ToList();
        return request =>
        {
            var query = HttpUtility.ParseQueryString(request.Query);
            IEnumerable<JsonObject> matched = all;

            var owner = query["user_id"];
            if (owner is not null && owner.StartsWith("eq."))
                matched = matched.Where(r => string.Equals(r["user_id"]?.ToString(), owner[3..], StringComparison.OrdinalIgnoreCase));

            var type = query["type"];
            if (type is not null && type.StartsWith("ilike."))
                matched = matched.Where(r => string.Equals(r["type"]?.ToString(), type[6..], StringComparison.OrdinalIgnoreCase));

            var id = query["id"];
            if (id is not null && id.StartsWith("eq."))
                matched = matched.Where(r => r["id"]?.ToString() == id[3..]);

            // The SDK writes a descending order as "keyword_length.desc.nullsfirst".
            if (query["order"]?.StartsWith("keyword_length.desc") == true)
                matched = matched.OrderByDescending(r => r["keyword_length"]!.GetValue<int>());

            var list = matched.ToList();
            if (request.Headers.TryGetValue("Accept", out var accept) && accept.Contains("vnd.pgrst.object"))
                return list.Count == 1
                    ? new FakeResponse(list[0].ToJsonString())
                    : new FakeResponse("""{"code":"PGRST116","message":"no rows"}""", 406);

            return new FakeResponse(new JsonArray(list.Select(r => (JsonNode)JsonNode.Parse(r.ToJsonString())!).ToArray()).ToJsonString());
        };
    }
}
