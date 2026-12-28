# End-to-end test of the auth endpoints. Works in Windows PowerShell 5.1 and 7.
# The API must be running with COOKIE_SECURE=false. Creates one throwaway user.
param([string]$BaseUrl = "http://127.0.0.1:8080")

$ErrorActionPreference = "Stop"
$script:failed = 0

function Check($name, $expected, $actual) {
    if ($expected -eq $actual) { Write-Host "PASS $name" -ForegroundColor Green }
    else {
        Write-Host "FAIL $name (expected $expected, got $actual)" -ForegroundColor Red
        $script:failed++
    }
}

# Returns the HTTP status code, including for 4xx and 5xx responses.
function Call($method, $path, $body, $session, $headers = @{}) {
    $request = @{ Method = $method; Uri = "$BaseUrl$path"; UseBasicParsing = $true; Headers = $headers }
    if ($session) { $request.WebSession = $session }
    if ($body) {
        $request.Body = ($body | ConvertTo-Json -Compress)
        $request.ContentType = "application/json"
    }
    try { return [int](Invoke-WebRequest @request).StatusCode }
    catch {
        if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
        throw
    }
}

function New-TokenSession($token) {
    $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $s.Cookies.Add([uri]"$BaseUrl/", (New-Object System.Net.Cookie("orbit_session", $token)))
    return $s
}

$email = "test-$([guid]::NewGuid().ToString('N'))@example.test"
$password = [guid]::NewGuid().ToString("N")
$account = @{ email = $email; password = $password }
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession

Check "me without a session" 401 (Call GET "/auth/me" $null $null)
Check "short password" 400 (Call POST "/auth/register" @{ email = $email; password = "short" } $null)
Check "register" 201 (Call POST "/auth/register" $account $session)

$cookie = $session.Cookies.GetCookies([uri]"$BaseUrl/")["orbit_session"]
if (-not $cookie) { throw "No session cookie was received." }
if ($cookie.Secure) { throw "The cookie is HTTPS-only. Restart the API with COOKIE_SECURE=false." }
Check "cookie is HttpOnly" $true $cookie.HttpOnly
$token = $cookie.Value

Check "me after register" 200 (Call GET "/auth/me" $null $session)
Check "duplicate email" 409 (Call POST "/auth/register" @{ email = $email.ToUpper(); password = $password } $null)
# A separate session, because PowerShell remembers custom headers on a session.
Check "cross-origin request blocked" 403 (Call POST "/auth/logout" $null (New-TokenSession $token) @{ "Sec-Fetch-Site" = "cross-site" })
Check "logout" 204 (Call POST "/auth/logout" $null $session)
Check "me after logout" 401 (Call GET "/auth/me" $null $session)

# Replay the old token to show the server deleted the session.
Check "old cookie rejected" 401 (Call GET "/auth/me" $null (New-TokenSession $token))

Check "wrong password" 401 (Call POST "/auth/login" @{ email = $email; password = "not-the-password" } $null)
Check "unknown email" 401 (Call POST "/auth/login" @{ email = "nobody-$email"; password = $password } $null)
Check "login" 200 (Call POST "/auth/login" $account $session)
Check "me after login" 200 (Call GET "/auth/me" $null $session)

if ($script:failed) { Write-Host "$script:failed check(s) failed"; exit 1 }
Write-Host "All checks passed"
