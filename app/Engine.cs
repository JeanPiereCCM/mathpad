using System.Text.Json;
using System.Text.Json.Nodes;
using Calcpad.Core;

namespace MathPad;

// Puente JSON entre la hoja (JS) y Calcpad.Core.
static class Engine
{
    static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowNamedFloatingPointLiterals
    };

    sealed class Request
    {
        public VisualSettings Settings { get; set; } = new();
        public List<VisualItem> Items { get; set; } = [];
    }

    static readonly object Gate = new();

    public static string Calculate(string requestJson)
    {
        var req = JsonSerializer.Deserialize<Request>(requestJson, Json);
        List<VisualOutput> outputs;
        lock (Gate)
            outputs = VisualEvaluator.Run(req.Items, req.Settings);
        return JsonSerializer.Serialize(outputs, Json);
    }

    public static string Serialize(object o) => JsonSerializer.Serialize(o, Json);
    public static JsonNode Parse(string s) => JsonNode.Parse(s);
}
