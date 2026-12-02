package twilioverify

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

const testAuthToken = "test-secret-token"

func newTestHandler(t *testing.T, responses map[string]fakeResponse) http.Handler {
	t.Helper()
	service, _ := newTestService(t, responses)
	service.methods = []string{MethodTOTP, MethodWhatsApp, MethodSMS}
	return NewHandler(service, testAuthToken)
}

func doRequest(handler http.Handler, method, target string, body any, token string) *httptest.ResponseRecorder {
	var bodyReader *bytes.Reader
	if body != nil {
		if b, ok := body.([]byte); ok {
			bodyReader = bytes.NewReader(b)
		} else {
			data, _ := json.Marshal(body)
			bodyReader = bytes.NewReader(data)
		}
	} else {
		bodyReader = bytes.NewReader([]byte{})
	}

	req := httptest.NewRequest(method, target, bodyReader)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	return recorder
}

func TestHealthz(t *testing.T) {
	handler := newTestHandler(t, nil)
	rec := doRequest(handler, "GET", "/healthz", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var res map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil || res["status"] != "ok" {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestAuthMiddleware(t *testing.T) {
	handler := newTestHandler(t, nil)

	t.Run("missing auth header", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{"destination": "+5511999994321"}, "")
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", rec.Code)
		}
		var errResp JSONError
		_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
		if errResp.Error != "unauthorized" {
			t.Fatalf("code = %q", errResp.Error)
		}
	})

	t.Run("invalid token", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{"destination": "+5511999994321"}, "wrong-token")
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", rec.Code)
		}
	})

	t.Run("valid token", func(t *testing.T) {
		handler := newTestHandler(t, map[string]fakeResponse{
			"POST " + servicePath("/Verifications"): {201, `{"sid":"VE1","status":"pending"}`},
		})
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{
			"method":      "whatsapp",
			"destination": "+5511999994321",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200, body: %s", rec.Code, rec.Body.String())
		}
	})
}

func TestEmptyTokenRejectsEveryRequest(t *testing.T) {
	service, fake := newTestService(t, nil)
	handler := NewHandler(service, "")
	rec := doRequest(handler, "POST", "/v1/start", map[string]string{"destination": "+5511999994321"}, " ")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
	if len(fake.recorded()) != 0 {
		t.Fatal("request reached Twilio")
	}
	if rec := doRequest(handler, "GET", "/healthz", nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("healthz status = %d, want 200", rec.Code)
	}
}

func TestHTTPStartVerification(t *testing.T) {
	path := servicePath("/Verifications")
	handler := newTestHandler(t, map[string]fakeResponse{
		"POST " + path: {201, `{"sid":"VE1","status":"pending"}`},
	})

	t.Run("happy path whatsapp", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{
			"method":      "whatsapp",
			"destination": "+5511999994321",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var resp StartResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Destination != "+55•••••••4321" || resp.Status != "pending" || resp.Method != "whatsapp" {
			t.Fatalf("resp = %+v", resp)
		}
	})

	t.Run("happy path sms", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{
			"method":      "sms",
			"destination": "+14155552671",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("invalid destination", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{
			"method":      "whatsapp",
			"destination": "not-e164",
		}, testAuthToken)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d", rec.Code)
		}
		var errResp JSONError
		_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
		if errResp.Error != "invalid_destination" {
			t.Fatalf("err = %q", errResp.Error)
		}
	})

	t.Run("unsupported method", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/start", map[string]string{
			"method":      "carrier_pigeon",
			"destination": "+5511999994321",
		}, testAuthToken)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d", rec.Code)
		}
		var errResp JSONError
		_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
		if errResp.Error != "unsupported_method" {
			t.Fatalf("err = %q", errResp.Error)
		}
	})
}

func TestHTTPCheckVerification(t *testing.T) {
	path := servicePath("/VerificationCheck")

	t.Run("approved code", func(t *testing.T) {
		handler := newTestHandler(t, map[string]fakeResponse{"POST " + path: {200, `{"status":"approved"}`}})
		rec := doRequest(handler, "POST", "/v1/check", map[string]string{
			"destination": "+5511999994321",
			"code":        "123456",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("invalid code", func(t *testing.T) {
		handler := newTestHandler(t, map[string]fakeResponse{"POST " + path: {200, `{"status":"pending"}`}})
		rec := doRequest(handler, "POST", "/v1/check", map[string]string{
			"destination": "+5511999994321",
			"code":        "000000",
		}, testAuthToken)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d", rec.Code)
		}
		var errResp JSONError
		_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
		if errResp.Error != "invalid_code" {
			t.Fatalf("err = %q", errResp.Error)
		}
	})

	t.Run("max attempts", func(t *testing.T) {
		handler := newTestHandler(t, map[string]fakeResponse{"POST " + path: {429, `{"code":60202,"message":"max attempts","status":429}`}})
		rec := doRequest(handler, "POST", "/v1/check", map[string]string{
			"destination": "+5511999994321",
			"code":        "000000",
		}, testAuthToken)
		if rec.Code != http.StatusTooManyRequests {
			t.Fatalf("status = %d", rec.Code)
		}
		var errResp JSONError
		_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
		if errResp.Error != "max_attempts" {
			t.Fatalf("err = %q", errResp.Error)
		}
	})
}

func TestHTTPTOTPFlow(t *testing.T) {
	entitiesPath := servicePath("/Entities")
	factorsPath := servicePath("/Entities/" + IdentityFor(testDID) + "/Factors")
	challengesPath := servicePath("/Entities/" + IdentityFor(testDID) + "/Challenges")

	handler := newTestHandler(t, map[string]fakeResponse{
		"POST " + entitiesPath: {201, `{"identity":"x"}`},
		"POST " + factorsPath: {201, `{"sid":"YF1","status":"unverified",
			"binding":{"secret":"JBSWY3DPEHPK3PXP","uri":"otpauth://totp/Svc:digest?secret=JBSWY3DPEHPK3PXP"}}`},
		"POST " + factorsPath + "/YF1":   {200, `{"sid":"YF1","status":"verified"}`},
		"POST " + challengesPath:         {201, `{"sid":"YC1","status":"approved"}`},
		"DELETE " + factorsPath + "/YF1": {204, ``},
	})

	var state string
	t.Run("enroll", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/totp/enroll", map[string]string{
			"identity":     testDID,
			"issuer":       "TestIssuer",
			"account_name": "user@example.com",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var resp TOTPEnrollResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Secret != "JBSWY3DPEHPK3PXP" || resp.State == "" {
			t.Fatalf("resp = %+v", resp)
		}
		state = resp.State
	})

	t.Run("confirm", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/totp/confirm", map[string]string{
			"state": state,
			"code":  "123456",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var resp TOTPConfirmResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Status != "verified" {
			t.Fatalf("resp = %+v", resp)
		}
	})

	t.Run("check", func(t *testing.T) {
		rec := doRequest(handler, "POST", "/v1/totp/check", map[string]string{
			"state": state,
			"code":  "123456",
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("delete", func(t *testing.T) {
		rec := doRequest(handler, "DELETE", "/v1/totp", map[string]string{
			"state": state,
		}, testAuthToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})
}

func TestHTTPRequestBodySizeLimit(t *testing.T) {
	handler := newTestHandler(t, nil)
	largeBody := bytes.Repeat([]byte("a"), 70*1024) // 70 KB > 64 KB limit
	rec := doRequest(handler, "POST", "/v1/start", largeBody, testAuthToken)
	if rec.Code != http.StatusRequestEntityTooLarge && rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 413 or 400", rec.Code)
	}
}

func TestHTTPTOTPInvalidStateIsBadRequest(t *testing.T) {
	handler := newTestHandler(t, nil)
	for _, path := range []string{"/v1/totp/confirm", "/v1/totp/check"} {
		t.Run(path, func(t *testing.T) {
			for name, body := range map[string]map[string]string{
				"malformed state":  {"state": "not-a-state", "code": "123456"},
				"missing factor":   {"identity": testDID, "code": "123456"},
				"no state or keys": {"code": "123456"},
			} {
				rec := doRequest(handler, "POST", path, body, testAuthToken)
				if rec.Code != http.StatusBadRequest {
					t.Fatalf("%s: status = %d, want 400", name, rec.Code)
				}
				var errResp JSONError
				_ = json.Unmarshal(rec.Body.Bytes(), &errResp)
				if errResp.Error != "invalid_state" {
					t.Fatalf("%s: err = %q, want invalid_state", name, errResp.Error)
				}
			}
		})
	}
}

func TestHTTPStartRateLimitedByTwilio(t *testing.T) {
	handler := newTestHandler(t, map[string]fakeResponse{
		"POST " + servicePath("/Verifications"): {429, `{"code":60203,"message":"Max send attempts reached for +5511999994321","status":429}`},
	})
	rec := doRequest(handler, "POST", "/v1/start", map[string]string{
		"method":      "sms",
		"destination": "+5511999994321",
	}, testAuthToken)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", rec.Code)
	}
	if bytes.Contains(rec.Body.Bytes(), []byte("999994321")) {
		t.Fatalf("response leaks the phone number: %s", rec.Body.String())
	}
}
