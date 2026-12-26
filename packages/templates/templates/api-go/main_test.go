package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHealth(t *testing.T) {
	router, err := newRouter()
	if err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/health", nil))

	if response.Code != http.StatusOK {
		t.Fatalf("código %d, se esperaba 200", response.Code)
	}
	if body := response.Body.String(); body != `{"status":"ok"}` {
		t.Fatalf("respuesta inesperada: %s", body)
	}
}
