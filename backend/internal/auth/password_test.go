package auth

import "testing"

func TestPasswordHash(t *testing.T) {
	first, err := hashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	second, err := hashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if first == second {
		t.Fatal("hashes of the same password must use different salts")
	}

	for password, want := range map[string]bool{"correct horse battery staple": true, "wrong password": false} {
		got, err := verifyPassword(password, first)
		if err != nil || got != want {
			t.Errorf("verifyPassword(%q) = %v, %v; want %v", password, got, err, want)
		}
	}

	if _, err := verifyPassword("x", "not a hash"); err == nil {
		t.Error("expected an error for a malformed hash")
	}
}
