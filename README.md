# Orbit

## Run the backend (Windows PowerShell)

You need Docker Desktop (running) and Go 1.25 or newer.
Run everything from the project root.

### 1. Create `.env` (first time only)

This generates a random local database password. `.env` is ignored by Git.

```powershell
if (-not (Test-Path .env)) {
    $pw = [guid]::NewGuid().ToString("N")
    Set-Content -Path .env -Encoding ascii -Value "POSTGRES_PASSWORD=$pw", "POSTGRES_PORT=5432"
}
```

If port 5432 is already in use (for example by a local PostgreSQL), change
`POSTGRES_PORT` in `.env` to `5433`.

### 2. Load the settings

Repeat this in every new PowerShell window.

```powershell
Get-Content .env | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') { Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2] }
}
$env:DATABASE_URL = "postgres://orbit:$($env:POSTGRES_PASSWORD)@127.0.0.1:$($env:POSTGRES_PORT)/orbit?sslmode=disable"
```

### 3. Start PostgreSQL

```powershell
docker compose up -d --wait
```

### 4. Download Go dependencies (first time only)

This also creates `backend/go.sum`. Commit that file.

```powershell
go -C backend mod tidy
```

### 5. Apply the migrations

The first run takes a while because Go compiles goose.

```powershell
go run github.com/pressly/goose/v3/cmd/goose@v3.30.2 -dir backend/migrations postgres "$env:DATABASE_URL" up
```

Use `status` instead of `up` to see what has been applied, or `down` to undo
the latest migration (this drops that table and its data).

### 6. Start the API

```powershell
go -C backend run ./cmd/api
```

It listens on `127.0.0.1:8080`. Set `$env:HTTP_ADDR` to change that.

### 7. Check it (in a second window)

```powershell
curl.exe -i http://127.0.0.1:8080/health
```

`200 {"status":"ok"}` means the API can reach the database.
`503 {"status":"unavailable"}` means it cannot.

### Stop

Press `Ctrl+C` in the API window, then:

```powershell
docker compose down
```

The data is kept. The password is stored in the database volume when it is
first created, so keep `.env`. `docker compose down -v` deletes the volume and
**all data**, which lets you start again with a new password.
