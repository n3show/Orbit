package nodes

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// Invalid requests must be rejected before the database is used: the handler
// has no queries here, so reaching them would panic.
func TestInvalidRequests(t *testing.T) {
	r := chi.NewRouter()
	r.Route("/nodes", NewHandler(nil).Routes)
	const id = "/nodes/00000000-0000-0000-0000-000000000001"

	tests := []struct {
		name, method, path, body string
		want                     int
	}{
		{"missing type", "POST", "/nodes", `{"title":"a"}`, 400},
		{"missing title", "POST", "/nodes", `{"type":"note"}`, 400},
		{"unknown type", "POST", "/nodes", `{"type":"account","title":"a"}`, 400},
		{"blank title", "POST", "/nodes", `{"type":"note","title":"  "}`, 400},
		{"long title", "POST", "/nodes", `{"type":"note","title":"` + strings.Repeat("é", 201) + `"}`, 400},
		{"NUL in title", "POST", "/nodes", `{"type":"note","title":"a\u0000b"}`, 400},
		{"data is an array", "POST", "/nodes", `{"type":"note","title":"a","data": []}`, 400},
		{"data is null", "POST", "/nodes", `{"type":"note","title":"a","data":null}`, 400},
		{"x out of range", "POST", "/nodes", `{"type":"note","title":"a","x":1e999}`, 400},
		{"user_id is not accepted", "POST", "/nodes", `{"type":"note","title":"a","user_id":"x"}`, 400},
		{"two JSON values", "POST", "/nodes", `{"type":"note","title":"a"}{}`, 400},
		{"body too large", "POST", "/nodes", `{"title":"` + strings.Repeat("a", maxBodyBytes) + `"}`, 413},
		{"patch unknown type", "PATCH", id, `{"type":"x"}`, 400},
		{"patch blank title", "PATCH", id, `{"title":""}`, 400},
		{"patch data is a string", "PATCH", id, `{"data":"x"}`, 400},
		{"get bad id", "GET", "/nodes/abc", "", 400},
		{"patch bad id", "PATCH", "/nodes/abc", `{}`, 400},
		{"delete bad id", "DELETE", "/nodes/abc", "", 400},
		{"neighbors bad id", "GET", "/nodes/abc/neighbors", "", 400},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != tt.want {
				t.Errorf("got %d %s, want %d", rec.Code, rec.Body, tt.want)
			}
		})
	}

	req := httptest.NewRequest("POST", "/nodes", strings.NewReader(`{"type":"note","title":"a"}`))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Errorf("without Content-Type: got %d, want 415", rec.Code)
	}
}
