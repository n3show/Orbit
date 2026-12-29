package nodetypes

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
	r.Route("/node-types", NewHandler(nil).Routes)
	const id = "/node-types/00000000-0000-0000-0000-000000000001"

	tests := []struct{ name, method, path, body string }{
		{"no name", "POST", "/node-types", `{"color":"#123456","shape":"pill"}`},
		{"no color", "POST", "/node-types", `{"name":"a","shape":"pill"}`},
		{"no shape", "POST", "/node-types", `{"name":"a","color":"#123456"}`},
		{"blank name", "POST", "/node-types", `{"name":" ","color":"#123456","shape":"pill"}`},
		{"long name", "POST", "/node-types", `{"name":"` + strings.Repeat("é", 51) + `","color":"#123456","shape":"pill"}`},
		{"NUL in name", "POST", "/node-types", `{"name":"a\u0000b","color":"#123456","shape":"pill"}`},
		{"color name", "POST", "/node-types", `{"name":"a","color":"red","shape":"pill"}`},
		{"color with more text", "POST", "/node-types", `{"name":"a","color":"#123456;x","shape":"pill"}`},
		{"unknown shape", "POST", "/node-types", `{"name":"a","color":"#123456","shape":"star"}`},
		{"user_id is not accepted", "POST", "/node-types", `{"name":"a","color":"#123456","shape":"pill","user_id":"x"}`},
		{"patch blank name", "PATCH", id, `{"name":""}`},
		{"patch bad color", "PATCH", id, `{"color":"#12345"}`},
		{"patch unknown shape", "PATCH", id, `{"shape":""}`},
		{"patch bad id", "PATCH", "/node-types/abc", `{}`},
		{"delete bad id", "DELETE", "/node-types/abc", ""},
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
