package twilioverify

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
)

const (
	testAccountSID = "ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	testServiceSID = "VAbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	testDID        = "did:plc:abcdefghijklmnop"
)

type recordedRequest struct {
	Method   string
	Path     string
	Form     url.Values
	Username string
	Password string
}

type fakeResponse struct {
	Status int
	Body   string
}

// fakeTwilio answers "METHOD path" with canned responses and records requests.
type fakeTwilio struct {
	mu        sync.Mutex
	responses map[string]fakeResponse
	requests  []recordedRequest
}

func newFakeTwilio(t *testing.T, responses map[string]fakeResponse) (*fakeTwilio, *http.Client) {
	t.Helper()
	fake := &fakeTwilio{responses: responses}
	server := httptest.NewServer(fake)
	t.Cleanup(server.Close)
	target, err := url.Parse(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	httpClient := &http.Client{Transport: rewriteTransport{target: target}}
	return fake, httpClient
}

func (f *fakeTwilio) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	username, password, _ := r.BasicAuth()
	f.mu.Lock()
	f.requests = append(f.requests, recordedRequest{r.Method, r.URL.Path, r.PostForm, username, password})
	response, ok := f.responses[r.Method+" "+r.URL.Path]
	f.mu.Unlock()
	if !ok {
		response = fakeResponse{404, `{"code":20404,"message":"unexpected request","status":404}`}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(response.Status)
	_, _ = w.Write([]byte(response.Body))
}

func (f *fakeTwilio) recorded() []recordedRequest {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]recordedRequest(nil), f.requests...)
}

type rewriteTransport struct{ target *url.URL }

func (t rewriteTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	clone := r.Clone(r.Context())
	clone.URL.Scheme = t.target.Scheme
	clone.URL.Host = t.target.Host
	clone.Host = t.target.Host
	return http.DefaultTransport.RoundTrip(clone)
}

func newTestService(t *testing.T, responses map[string]fakeResponse) (*Service, *fakeTwilio) {
	t.Helper()
	fake, httpClient := newFakeTwilio(t, responses)
	service, err := New(Config{
		AccountSID: testAccountSID,
		AuthToken:  "token",
		ServiceSID: testServiceSID,
		HTTPClient: httpClient,
	})
	if err != nil {
		t.Fatal(err)
	}
	return service, fake
}

func servicePath(suffix string) string { return "/v2/Services/" + testServiceSID + suffix }
