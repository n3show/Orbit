package edges

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// Invalid requests must be rejected before the database is used: the handler
// has no queries here, so reaching them would panic.
func TestInvalidRequests(t *testing.T) {
	r := chi.NewRouter()
	r.Route("/edges", NewHandler(nil).Routes)
	const ends = `"source_id":"00000000-0000-0000-0000-000000000001","target_id":"00000000-0000-0000-0000-000000000002"`

	tests := []struct{ name, method, path, body string }{
		{"no ends", "POST", "/edges", `{}`},
		{"no target", "POST", "/edges", `{"source_id":"00000000-0000-0000-0000-000000000001"}`},
		{"null target", "POST", "/edges", `{"source_id":"00000000-0000-0000-0000-000000000001","target_id":null}`},
		{"bad source", "POST", "/edges", `{"source_id":"abc","target_id":"00000000-0000-0000-0000-000000000002"}`},
		{"long label", "POST", "/edges", `{` + ends + `,"label":"` + strings.Repeat("a", 201) + `"}`},
		{"NUL in label", "POST", "/edges", `{` + ends + `,"label":"a\u0000b"}`},
		{"user_id is not accepted", "POST", "/edges", `{` + ends + `,"user_id":"x"}`},
		{"patch no label", "PATCH", "/edges/00000000-0000-0000-0000-000000000001", `{}`},
		{"patch long label", "PATCH", "/edges/00000000-0000-0000-0000-000000000001", `{"label":"` + strings.Repeat("a", 201) + `"}`},
		{"patch ends", "PATCH", "/edges/00000000-0000-0000-0000-000000000001", `{"label":"a",` + ends + `}`},
		{"patch bad id", "PATCH", "/edges/abc", `{"label":"a"}`},
		{"delete bad id", "DELETE", "/edges/abc", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != 400 {
				t.Errorf("got %d %s, want 400", rec.Code, rec.Body)
			}
		})
	}
}
