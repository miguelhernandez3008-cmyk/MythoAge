using System;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace OlympusReborn.Networking
{
    public sealed class ApiResponse
    {
        public HttpStatusCode StatusCode { get; init; }
        public string RawBody { get; init; } = string.Empty;
        public bool IsSuccess => (int)StatusCode >= 200 && (int)StatusCode < 300;
    }

    /// <summary>
    /// Cliente HTTP REST para el backend de Olympus Reborn con renovación transparente de JWT.
    /// </summary>
    public sealed class OlympusApiClient
    {
        private readonly HttpClient _httpClient;
        private string? _accessToken;
        private string? _refreshToken;

        public bool IsAuthenticated => !string.IsNullOrEmpty(_accessToken);

        public OlympusApiClient(HttpClient httpClient, Uri baseUri)
        {
            _httpClient = httpClient ?? throw new ArgumentNullException(nameof(httpClient));
            _httpClient.BaseAddress = baseUri ?? throw new ArgumentNullException(nameof(baseUri));
        }

        public void SetTokens(string accessToken, string refreshToken)
        {
            _accessToken = accessToken;
            _refreshToken = refreshToken;
        }

        public void ClearSession()
        {
            _accessToken = null;
            _refreshToken = null;
        }

        public async Task<ApiResponse> SendJsonAsync(
            HttpMethod method,
            string relativePath,
            string? jsonBody = null,
            bool retryOnUnauthorized = true,
            CancellationToken cancellationToken = default)
        {
            using var request = BuildRequest(method, relativePath, jsonBody);
            using var response = await _httpClient.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);

            if (response.StatusCode == HttpStatusCode.Unauthorized &&
                retryOnUnauthorized &&
                !string.IsNullOrEmpty(_refreshToken))
            {
                var refreshed = await TryRefreshAccessTokenAsync(cancellationToken).ConfigureAwait(false);
                if (refreshed)
                {
                    return await SendJsonAsync(method, relativePath, jsonBody, retryOnUnauthorized: false, cancellationToken)
                        .ConfigureAwait(false);
                }
            }

            return new ApiResponse
            {
                StatusCode = response.StatusCode,
                RawBody = body
            };
        }

        private async Task<bool> TryRefreshAccessTokenAsync(CancellationToken cancellationToken)
        {
            var payload = JsonSerializer.Serialize(new { refreshToken = _refreshToken });
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/refresh")
            {
                Content = new StringContent(payload, Encoding.UTF8, "application/json")
            };

            using var res = await _httpClient.SendAsync(req, cancellationToken).ConfigureAwait(false);
            if (!res.IsSuccessStatusCode)
                return false;

            var raw = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
            using var doc = JsonDocument.Parse(raw);
            if (doc.RootElement.TryGetProperty("accessToken", out var tokenProp))
            {
                var nextToken = tokenProp.GetString();
                if (!string.IsNullOrEmpty(nextToken))
                {
                    _accessToken = nextToken;
                    return true;
                }
            }

            return false;
        }

        private HttpRequestMessage BuildRequest(HttpMethod method, string relativePath, string? jsonBody)
        {
            var request = new HttpRequestMessage(method, relativePath);
            if (!string.IsNullOrEmpty(_accessToken))
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _accessToken);
            }

            if (jsonBody != null)
            {
                request.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
            }

            return request;
        }
    }
}
