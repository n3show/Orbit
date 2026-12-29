# End-to-end test of the nodes, node types and edges endpoints. Works in Windows PowerShell 5.1 and 7.
# Checks that one user cannot read or change another user's data.
# The API must be running with COOKIE_SECURE=false. Creates two throwaway users.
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

# Returns the HTTP status code and the decoded JSON body. The body is only set
# for successful responses.
function Call($method, $path, $body, $session) {
    $request = @{ Method = $method; Uri = "$BaseUrl$path"; UseBasicParsing = $true }
    if ($session) { $request.WebSession = $session }
    if ($null -ne $body) {
        $request.Body = ($body | ConvertTo-Json -Compress -Depth 10)
        $request.ContentType = "application/json"
    }
    try {
        $response = Invoke-WebRequest @request
        $json = $null
        if ([int]$response.StatusCode -ne 204) { $json = $response.Content | ConvertFrom-Json }
        return @{ Status = [int]$response.StatusCode; Body = $json }
    }
    catch {
        if ($_.Exception.Response) { return @{ Status = [int]$_.Exception.Response.StatusCode; Body = $null } }
        throw
    }
}

function Status($method, $path, $body, $session) {
    return (Call $method $path $body $session).Status
}

# Returns the ids in a list response as one sorted string, so lists are easy to compare.
function Ids($path, $session, $property = "id") {
    $response = Call GET $path $null $session
    if ($response.Status -ne 200) { return "status $($response.Status)" }
    return Join-Ids @($response.Body | Where-Object { $_ } | ForEach-Object { $_.$property })
}

function Join-Ids($ids) { return (@($ids) | Sort-Object) -join "," }

# Creates something and returns it. The other checks need it, so a failure stops the script.
function New-Resource($path, $body, $session) {
    $response = Call POST $path $body $session
    if ($response.Status -ne 201) { throw "POST $path returned $($response.Status), expected 201." }
    return $response.Body
}

function New-UserSession {
    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $account = @{
        email    = "test-$([guid]::NewGuid().ToString('N'))@example.test"
        password = [guid]::NewGuid().ToString("N")
    }
    New-Resource "/auth/register" $account $session | Out-Null
    $cookie = $session.Cookies.GetCookies([uri]"$BaseUrl/")["orbit_session"]
    if (-not $cookie) { throw "No session cookie was received. Is the API running with COOKIE_SECURE=false?" }
    return $session
}

$missing = "00000000-0000-0000-0000-000000000001"
$alice = New-UserSession
$bob = New-UserSession

# Without a session
Check "nodes without a session" 401 (Status GET "/nodes" $null $null)
Check "create node without a session" 401 (Status POST "/nodes" @{ title = "x" } $null)
Check "types without a session" 401 (Status GET "/node-types" $null $null)
Check "edges without a session" 401 (Status GET "/edges" $null $null)

# Alice has the default types and adds her own
$types = @{}
(Call GET "/node-types" $null $alice).Body | ForEach-Object { $types[$_.name] = $_.id }
Check "default types" "Category,Job,Note,Person" (($types.Keys | Sort-Object) -join ",")
$book = New-Resource "/node-types" @{ name = "Book"; color = "#336699"; shape = "paper" } $alice
Check "type name already used" 409 (Status POST "/node-types" @{ name = "book"; color = "#000000"; shape = "pill" } $alice)
Check "bad color" 400 (Status POST "/node-types" @{ name = "x"; color = "red"; shape = "pill" } $alice)
Check "rename type" "Books" (Call PATCH "/node-types/$($book.id)" @{ name = "Books" } $alice).Body.name

# Alice works with her own nodes
$person = New-Resource "/nodes" @{ type_id = $types["Person"]; title = "Person" } $alice
$note = New-Resource "/nodes" @{ type_id = $types["Note"]; title = "Note"; data = @{ text = "private" }; x = 10.5; y = -3 } $alice
$job = New-Resource "/nodes" @{ type_id = $types["Job"]; title = "Job" } $alice
$dune = New-Resource "/nodes" @{ type_id = $book.id; title = "Dune" } $alice
Check "created data" "private" $note.data.text
Check "list nodes" (Join-Ids $person.id, $note.id, $job.id, $dune.id) (Ids "/nodes" $alice)
Check "node type" $types["Note"] $note.type_id
Check "unknown type" 404 (Status POST "/nodes" @{ type_id = $missing; title = "x" } $alice)
Check "missing title" 400 (Status POST "/nodes" @{ type_id = $types["Note"] } $alice)

$patched = Call PATCH "/nodes/$($note.id)" @{ title = "Changed" } $alice
Check "patch node" 200 $patched.Status
Check "patch changes the title" "Changed" $patched.Body.title
Check "patch keeps the data" "private" $patched.Body.data.text
Check "patch keeps the position" 10.5 $patched.Body.x
Check "patch keeps the type" $types["Note"] $patched.Body.type_id

# Alice links her nodes
$out = New-Resource "/edges" @{ source_id = $person.id; target_id = $job.id; label = "works at" } $alice
$in = New-Resource "/edges" @{ source_id = $note.id; target_id = $person.id } $alice
Check "edge label" "works at" $out.label
Check "edge without a label" "" $in.label
Check "change a label" "leads" (Call PATCH "/edges/$($out.id)" @{ label = "leads" } $alice).Body.label
Check "list edges" (Join-Ids $out.id, $in.id) (Ids "/edges" $alice)
Check "edge to a missing node" 404 (Status POST "/edges" @{ source_id = $person.id; target_id = $missing } $alice)

$neighbors = (Call GET "/nodes/$($person.id)/neighbors" $null $alice).Body
$outgoing = $neighbors | Where-Object { $_.direction -eq "out" }
$incoming = $neighbors | Where-Object { $_.direction -eq "in" }
Check "outgoing neighbor" $job.id $outgoing.node.id
Check "incoming neighbor" $note.id $incoming.node.id

# Bob cannot read Alice's data
$bobNode = New-Resource "/nodes" @{ title = "Bob" } $bob
Check "Bob lists only his nodes" $bobNode.id (Ids "/nodes" $bob)
Check "Bob lists no edges" "" (Ids "/edges" $bob)
Check "Bob reads Alice's node" 404 (Status GET "/nodes/$($note.id)" $null $bob)
Check "Bob reads Alice's neighbors" 404 (Status GET "/nodes/$($person.id)/neighbors" $null $bob)

# Bob cannot see, change or use Alice's types
Check "Bob does not see Alice's type" $false ((Ids "/node-types" $bob).Contains($book.id))
Check "Bob patches Alice's type" 404 (Status PATCH "/node-types/$($book.id)" @{ name = "Hacked" } $bob)
Check "Bob deletes Alice's type" 404 (Status DELETE "/node-types/$($book.id)" $null $bob)
Check "Bob creates a node with Alice's type" 404 (Status POST "/nodes" @{ title = "x"; type_id = $book.id } $bob)
Check "Bob gives his node Alice's type" 404 (Status PATCH "/nodes/$($bobNode.id)" @{ type_id = $book.id } $bob)

# Bob cannot change Alice's data
Check "Bob patches Alice's node" 404 (Status PATCH "/nodes/$($note.id)" @{ title = "Hacked" } $bob)
Check "Bob deletes Alice's node" 404 (Status DELETE "/nodes/$($note.id)" $null $bob)
Check "Bob deletes Alice's edge" 404 (Status DELETE "/edges/$($out.id)" $null $bob)
Check "Bob changes Alice's label" 404 (Status PATCH "/edges/$($out.id)" @{ label = "Hacked" } $bob)
Check "Bob links to Alice's node" 404 (Status POST "/edges" @{ source_id = $bobNode.id; target_id = $note.id } $bob)
Check "Bob links from Alice's node" 404 (Status POST "/edges" @{ source_id = $note.id; target_id = $bobNode.id } $bob)
Check "Bob links two of Alice's nodes" 404 (Status POST "/edges" @{ source_id = $note.id; target_id = $job.id } $bob)

# Alice's data is still there and unchanged
$after = Call GET "/nodes/$($note.id)" $null $alice
Check "Alice's node is still there" 200 $after.Status
Check "Alice's title is unchanged" "Changed" $after.Body.title
Check "Alice's type is unchanged" "Books" ((Call GET "/node-types" $null $alice).Body | Where-Object { $_.id -eq $book.id }).name
Check "Alice's edges are unchanged" (Join-Ids $out.id, $in.id) (Ids "/edges" $alice)

# Deleting, which also cleans up
Check "delete a type in use" 204 (Status DELETE "/node-types/$($book.id)" $null $alice)
$dune = (Call GET "/nodes/$($dune.id)" $null $alice).Body
Check "its node is kept" "Dune" $dune.title
Check "its node has no type" $null $dune.type_id
Check "delete edge" 204 (Status DELETE "/edges/$($out.id)" $null $alice)
Check "delete edge again" 404 (Status DELETE "/edges/$($out.id)" $null $alice)
Check "delete node" 204 (Status DELETE "/nodes/$($person.id)" $null $alice)
Check "its other edge is deleted too" "" (Ids "/edges" $alice)
foreach ($node in $note, $job, $dune) {
    Check "delete $($node.title)" 204 (Status DELETE "/nodes/$($node.id)" $null $alice)
}
Check "delete Bob's node" 204 (Status DELETE "/nodes/$($bobNode.id)" $null $bob)

if ($script:failed) { Write-Host "$script:failed check(s) failed"; exit 1 }
Write-Host "All checks passed"
