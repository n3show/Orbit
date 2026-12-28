package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

const unknownID = "00000000-0000-0000-0000-000000000001"

func newTestRouter(t *testing.T, databaseURL string) (http.Handler, *pgxpool.Pool) {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return newRouter(pool, false), pool
}

// Needs no database: requests without a cookie are rejected before any query.
func TestLoginRequired(t *testing.T) {
	router, _ := newTestRouter(t, "postgres://unused@127.0.0.1:1/unused")
	for _, route := range []string{
		"GET /nodes", "POST /nodes",
		"GET /nodes/" + unknownID, "PATCH /nodes/" + unknownID, "DELETE /nodes/" + unknownID,
		"GET /nodes/" + unknownID + "/neighbors",
		"GET /edges", "POST /edges", "DELETE /edges/" + unknownID,
	} {
		method, path, _ := strings.Cut(route, " ")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader("{}")))
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s: got %d, want 401", route, rec.Code)
		}
	}
}

type testNode struct {
	ID    string         `json:"id"`
	Type  string         `json:"type"`
	Title string         `json:"title"`
	Data  map[string]any `json:"data"`
	X     float64        `json:"x"`
	Y     float64        `json:"y"`
}

type testEdge struct {
	ID       string `json:"id"`
	SourceID string `json:"source_id"`
	TargetID string `json:"target_id"`
	Label    string `json:"label"`
}

type testNeighbor struct {
	EdgeID    string   `json:"edge_id"`
	Label     string   `json:"label"`
	Direction string   `json:"direction"`
	Node      testNode `json:"node"`
}

// client sends requests as one logged-in user.
type client struct {
	t      *testing.T
	router http.Handler
	cookie *http.Cookie
}

// newClient registers a user and deletes it, with all its data, after the test.
func newClient(t *testing.T, router http.Handler, pool *pgxpool.Pool) *client {
	t.Helper()
	c := &client{t: t, router: router}
	email := "test-" + strings.ToLower(rand.Text()) + "@example.test"
	t.Cleanup(func() {
		if _, err := pool.Exec(context.Background(), "DELETE FROM users WHERE email = $1", email); err != nil {
			t.Errorf("delete test user: %v", err)
		}
	})
	rec := c.send("POST", "/auth/register", `{"email":"`+email+`","password":"`+rand.Text()+`"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("register: %d %s", rec.Code, rec.Body)
	}
	c.cookie = rec.Result().Cookies()[0]
	return c
}

func (c *client) send(method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	rec := httptest.NewRecorder()
	c.router.ServeHTTP(rec, req)
	return rec
}

// expect sends a request, checks the status and decodes the response into out
// unless out is nil.
func (c *client) expect(want int, method, path, body string, out any) {
	c.t.Helper()
	rec := c.send(method, path, body)
	if rec.Code != want {
		c.t.Fatalf("%s %s: got %d %s, want %d", method, path, rec.Code, rec.Body, want)
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			c.t.Fatalf("%s %s: %v", method, path, err)
		}
	}
}

func (c *client) createNode(body string) testNode {
	c.t.Helper()
	var n testNode
	c.expect(201, "POST", "/nodes", body, &n)
	return n
}

func (c *client) createEdge(source, target testNode, label string) testEdge {
	c.t.Helper()
	var e testEdge
	c.expect(201, "POST", "/edges", edgeBody(source.ID, target.ID, label), &e)
	return e
}

func edgeBody(source, target, label string) string {
	return `{"source_id":"` + source + `","target_id":"` + target + `","label":"` + label + `"}`
}

// databaseClients returns two users on the migrated database in TEST_DATABASE_URL.
func databaseClients(t *testing.T) (alice, bob *client) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	router, pool := newTestRouter(t, url)
	return newClient(t, router, pool), newClient(t, router, pool)
}

func TestNodes(t *testing.T) {
	alice, _ := databaseClients(t)

	if body := strings.TrimSpace(alice.send("GET", "/nodes", "").Body.String()); body != "[]" {
		t.Errorf("empty list: got %s, want []", body)
	}
	for _, typ := range []string{"person", "note", "job", "category"} {
		alice.createNode(`{"type":"` + typ + `","title":"a"}`)
	}

	n := alice.createNode(`{"type":"note","title":" First ","data":{"text":"hi"},"x":1.5,"y":-2}`)
	want := testNode{ID: n.ID, Type: "note", Title: "First", Data: map[string]any{"text": "hi"}, X: 1.5, Y: -2}
	if !reflect.DeepEqual(n, want) {
		t.Errorf("create: got %+v, want %+v", n, want)
	}
	path := "/nodes/" + n.ID

	// Only the fields that were sent change, also when the new value is zero.
	var got testNode
	alice.expect(200, "PATCH", path, `{"x":0}`, &got)
	want.X = 0
	if !reflect.DeepEqual(got, want) {
		t.Errorf("patch x: got %+v, want %+v", got, want)
	}
	got = testNode{}
	alice.expect(200, "PATCH", path, `{"type":"job","title":"Second","data":{},"y":3}`, &got)
	want = testNode{ID: n.ID, Type: "job", Title: "Second", Data: map[string]any{}, Y: 3}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("patch the rest: got %+v, want %+v", got, want)
	}
	got = testNode{}
	alice.expect(200, "GET", path, "", &got)
	if !reflect.DeepEqual(got, want) {
		t.Errorf("get: got %+v, want %+v", got, want)
	}

	// Valid JSON that jsonb cannot store is the client's error, not a 500.
	alice.expect(400, "POST", "/nodes", `{"type":"note","title":"a","data":{"a":"\u0000"}}`, nil)
	alice.expect(400, "PATCH", path, `{"data":{"a":"\u0000"}}`, nil)

	var list []testNode
	alice.expect(200, "GET", "/nodes", "", &list)
	if len(list) != 5 {
		t.Errorf("list: got %d nodes, want 5", len(list))
	}
	alice.expect(204, "DELETE", path, "", nil)
	alice.expect(404, "DELETE", path, "", nil)
	alice.expect(404, "GET", path, "", nil)
	alice.expect(404, "PATCH", path, `{"x":1}`, nil)
	alice.expect(404, "GET", path+"/neighbors", "", nil)
}

func TestEdgesAndNeighbors(t *testing.T) {
	alice, _ := databaseClients(t)
	a := alice.createNode(`{"type":"person","title":"A"}`)
	b := alice.createNode(`{"type":"job","title":"B"}`)
	c := alice.createNode(`{"type":"note","title":"C"}`)

	ab := alice.createEdge(a, b, "works at")
	if want := (testEdge{ID: ab.ID, SourceID: a.ID, TargetID: b.ID, Label: "works at"}); ab != want {
		t.Errorf("create: got %+v, want %+v", ab, want)
	}
	// The label is optional.
	var ca testEdge
	alice.expect(201, "POST", "/edges", `{"source_id":"`+c.ID+`","target_id":"`+a.ID+`"}`, &ca)
	alice.createEdge(b, c, "not a neighbor link of A")

	var got []testNeighbor
	alice.expect(200, "GET", "/nodes/"+a.ID+"/neighbors", "", &got)
	want := []testNeighbor{
		{EdgeID: ab.ID, Label: "works at", Direction: "out", Node: b},
		{EdgeID: ca.ID, Label: "", Direction: "in", Node: c},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("neighbors: got %+v, want %+v", got, want)
	}

	alice.expect(404, "POST", "/edges", edgeBody(a.ID, unknownID, ""), nil)
	alice.expect(204, "DELETE", "/edges/"+ab.ID, "", nil)
	alice.expect(404, "DELETE", "/edges/"+ab.ID, "", nil)

	// Deleting a node deletes its edges: only B -> C is left.
	alice.expect(204, "DELETE", "/nodes/"+a.ID, "", nil)
	var edges []testEdge
	alice.expect(200, "GET", "/edges", "", &edges)
	if len(edges) != 1 || edges[0].SourceID != b.ID {
		t.Errorf("edges after deleting A: got %+v", edges)
	}
}

func TestUsersAreIsolated(t *testing.T) {
	alice, bob := databaseClients(t)
	a1 := alice.createNode(`{"type":"note","title":"private 1"}`)
	a2 := alice.createNode(`{"type":"note","title":"private 2"}`)
	edge := alice.createEdge(a1, a2, "private")
	b1 := bob.createNode(`{"type":"note","title":"bob"}`)

	// Bob cannot read Alice's data.
	var nodes []testNode
	bob.expect(200, "GET", "/nodes", "", &nodes)
	if len(nodes) != 1 || nodes[0].ID != b1.ID {
		t.Errorf("Bob's nodes: got %+v", nodes)
	}
	var edges []testEdge
	bob.expect(200, "GET", "/edges", "", &edges)
	if len(edges) != 0 {
		t.Errorf("Bob's edges: got %+v", edges)
	}
	bob.expect(404, "GET", "/nodes/"+a1.ID, "", nil)
	bob.expect(404, "GET", "/nodes/"+a1.ID+"/neighbors", "", nil)

	// Bob cannot change it.
	bob.expect(404, "PATCH", "/nodes/"+a1.ID, `{"title":"hacked"}`, nil)
	bob.expect(404, "DELETE", "/nodes/"+a1.ID, "", nil)
	bob.expect(404, "DELETE", "/edges/"+edge.ID, "", nil)

	// Bob cannot link to it, from either end or between Alice's own nodes.
	bob.expect(404, "POST", "/edges", edgeBody(b1.ID, a1.ID, ""), nil)
	bob.expect(404, "POST", "/edges", edgeBody(a1.ID, b1.ID, ""), nil)
	bob.expect(404, "POST", "/edges", edgeBody(a1.ID, a2.ID, ""), nil)

	// Alice's data is unchanged.
	var got testNode
	alice.expect(200, "GET", "/nodes/"+a1.ID, "", &got)
	if !reflect.DeepEqual(got, a1) {
		t.Errorf("Alice's node: got %+v, want %+v", got, a1)
	}
	var neighbors []testNeighbor
	alice.expect(200, "GET", "/nodes/"+a1.ID+"/neighbors", "", &neighbors)
	if len(neighbors) != 1 || neighbors[0].EdgeID != edge.ID {
		t.Errorf("Alice's neighbors: got %+v", neighbors)
	}
}
