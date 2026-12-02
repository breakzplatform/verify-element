package twilioverify

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"testing"
)

func factorsPath() string { return servicePath("/Entities/" + IdentityFor(testDID) + "/Factors") }
func challengesPath() string {
	return servicePath("/Entities/" + IdentityFor(testDID) + "/Challenges")
}
func checkPath() string { return servicePath("/VerificationCheck") }

func totpState(t *testing.T) string {
	t.Helper()
	data, err := json.Marshal(TOTPData{Identity: IdentityFor(testDID), FactorSID: "YF1"})
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestIdentityIsDigestOfDID(t *testing.T) {
	identity := IdentityFor(testDID)
	if len(identity) != 64 || strings.Contains(identity, "plc") {
		t.Fatalf("identity = %q", identity)
	}
}

func TestEnrollTOTP(t *testing.T) {
	service, fake := newTestService(t, map[string]fakeResponse{
		"POST " + servicePath("/Entities"): {201, `{"identity":"x"}`},
		"POST " + factorsPath(): {201, `{"sid":"YF1","status":"unverified",
			"binding":{"secret":"JBSWY3DPEHPK3PXP","uri":"otpauth://totp/Svc:digest?secret=JBSWY3DPEHPK3PXP"}}`},
	})
	resp, err := service.EnrollTOTP(t.Context(), TOTPEnrollRequest{
		Identity: testDID, Issuer: "pds.example.com", AccountName: "alice.example.com",
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Secret != "JBSWY3DPEHPK3PXP" {
		t.Fatalf("secret = %q", resp.Secret)
	}
	parsed, err := url.Parse(resp.OTPAuthURI)
	if err != nil {
		t.Fatal(err)
	}
	if parsed.Scheme != "otpauth" || parsed.Path != "/pds.example.com:alice.example.com" ||
		parsed.Query().Get("issuer") != "pds.example.com" || parsed.Query().Get("secret") != "JBSWY3DPEHPK3PXP" {
		t.Fatalf("uri = %s", resp.OTPAuthURI)
	}
	data, err := ParseTOTPState(resp.State)
	if err != nil {
		t.Fatal(err)
	}
	if data.FactorSID != "YF1" || data.Identity != IdentityFor(testDID) {
		t.Fatalf("state = %+v", data)
	}

	requests := fake.recorded()
	if len(requests) != 2 {
		t.Fatalf("requests = %d", len(requests))
	}
	if requests[0].Form.Get("Identity") != IdentityFor(testDID) {
		t.Fatalf("entity form = %v", requests[0].Form)
	}
	form := requests[1].Form
	if form.Get("FactorType") != "totp" || form.Get("FriendlyName") == "" {
		t.Fatalf("factor form = %v", form)
	}
	for _, req := range requests {
		for _, values := range req.Form {
			for _, value := range values {
				if strings.Contains(value, "alice") || strings.Contains(value, "plc") {
					t.Fatalf("personal data sent to Twilio: %v", req.Form)
				}
			}
		}
	}
}

func TestEnrollTOTPEntityAlreadyExists(t *testing.T) {
	service, _ := newTestService(t, map[string]fakeResponse{
		"POST " + servicePath("/Entities"): {409, `{"code":20409,"message":"exists","status":409}`},
		"POST " + factorsPath():            {201, `{"sid":"YF2","binding":{"secret":"ABC"}}`},
	})
	if _, err := service.EnrollTOTP(t.Context(), TOTPEnrollRequest{Identity: testDID}); err != nil {
		t.Fatal(err)
	}
}

func TestConfirmTOTP(t *testing.T) {
	path := factorsPath() + "/YF1"
	state := totpState(t)

	t.Run("verified", func(t *testing.T) {
		service, fake := newTestService(t, map[string]fakeResponse{"POST " + path: {200, `{"sid":"YF1","status":"verified"}`}})
		resp, err := service.ConfirmTOTP(t.Context(), TOTPConfirmRequest{State: state, Code: " 123456 "})
		if err != nil {
			t.Fatal(err)
		}
		if resp.Status != "verified" || resp.FactorSID != "YF1" {
			t.Fatalf("resp = %+v", resp)
		}
		if fake.recorded()[0].Form.Get("AuthPayload") != "123456" {
			t.Fatalf("form = %v", fake.recorded()[0].Form)
		}
	})
	t.Run("unverified status", func(t *testing.T) {
		service, _ := newTestService(t, map[string]fakeResponse{"POST " + path: {200, `{"sid":"YF1","status":"unverified"}`}})
		_, err := service.ConfirmTOTP(t.Context(), TOTPConfirmRequest{State: state, Code: "000000"})
		if !errors.Is(err, ErrInvalidCode) {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("rejected payload", func(t *testing.T) {
		service, _ := newTestService(t, map[string]fakeResponse{"POST " + path: {400, `{"code":60200,"message":"Invalid parameter","status":400}`}})
		_, err := service.ConfirmTOTP(t.Context(), TOTPConfirmRequest{State: state, Code: "abc"})
		if !errors.Is(err, ErrInvalidCode) {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("too many attempts", func(t *testing.T) {
		service, _ := newTestService(t, map[string]fakeResponse{"POST " + path: {429, `{"code":60202,"message":"Max attempts","status":429}`}})
		_, err := service.ConfirmTOTP(t.Context(), TOTPConfirmRequest{State: state, Code: "123456"})
		if !errors.Is(err, ErrMaxAttempts) {
			t.Fatalf("err = %v", err)
		}
	})
}

func TestCheckTOTP(t *testing.T) {
	state := totpState(t)

	t.Run("approved", func(t *testing.T) {
		service, fake := newTestService(t, map[string]fakeResponse{"POST " + challengesPath(): {201, `{"sid":"YC1","status":"approved"}`}})
		err := service.CheckTOTP(t.Context(), TOTPCheckRequest{State: state, Code: "123456"})
		if err != nil {
			t.Fatal(err)
		}
		form := fake.recorded()[0].Form
		if form.Get("FactorSid") != "YF1" || form.Get("AuthPayload") != "123456" {
			t.Fatalf("form = %v", form)
		}
	})
	for _, status := range []string{"pending", "denied", "expired"} {
		t.Run(status, func(t *testing.T) {
			service, _ := newTestService(t, map[string]fakeResponse{"POST " + challengesPath(): {201, `{"status":"` + status + `"}`}})
			err := service.CheckTOTP(t.Context(), TOTPCheckRequest{State: state, Code: "123456"})
			if !errors.Is(err, ErrInvalidCode) {
				t.Fatalf("err = %v", err)
			}
		})
	}
	t.Run("max attempts", func(t *testing.T) {
		service, _ := newTestService(t, map[string]fakeResponse{"POST " + challengesPath(): {429, `{"code":60202,"message":"max attempts","status":429}`}})
		err := service.CheckTOTP(t.Context(), TOTPCheckRequest{State: state, Code: "123456"})
		if !errors.Is(err, ErrMaxAttempts) {
			t.Fatalf("err = %v", err)
		}
	})
}

func TestDeleteTOTP(t *testing.T) {
	path := factorsPath() + "/YF1"
	t.Run("deleted", func(t *testing.T) {
		service, fake := newTestService(t, map[string]fakeResponse{"DELETE " + path: {204, ``}})
		if err := service.DeleteTOTP(t.Context(), testDID, "YF1"); err != nil {
			t.Fatal(err)
		}
		if got := fake.recorded(); len(got) != 1 || got[0].Method != "DELETE" {
			t.Fatalf("requests = %+v", got)
		}
	})
	t.Run("already gone", func(t *testing.T) {
		service, _ := newTestService(t, map[string]fakeResponse{"DELETE " + path: {404, `{"code":20404,"message":"gone","status":404}`}})
		if err := service.DeleteTOTP(t.Context(), testDID, "YF1"); err != nil {
			t.Fatal(err)
		}
	})
}

func TestStartVerificationWhatsAppAndSMS(t *testing.T) {
	path := servicePath("/Verifications")
	service, fake := newTestService(t, map[string]fakeResponse{
		"POST " + path: {201, `{"sid":"VE1","status":"pending"}`},
	})
	// WhatsApp
	resp, err := service.Start(t.Context(), StartRequest{
		Method:      MethodWhatsApp,
		Destination: "+5511999994321",
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Destination != "+55•••••••4321" || resp.Status != "pending" {
		t.Fatalf("resp = %+v", resp)
	}
	if fake.recorded()[0].Form.Get("Channel") != "whatsapp" {
		t.Fatalf("form = %v", fake.recorded()[0].Form)
	}

	// SMS with service configured with sms
	smsService, smsFake := newTestService(t, map[string]fakeResponse{
		"POST " + path: {201, `{"sid":"VE2","status":"pending"}`},
	})
	smsService.methods = []string{MethodSMS, MethodWhatsApp, MethodTOTP}
	respSMS, err := smsService.Start(t.Context(), StartRequest{
		Method:      MethodSMS,
		Destination: "+14155552671",
	})
	if err != nil {
		t.Fatal(err)
	}
	if respSMS.Status != "pending" {
		t.Fatalf("resp = %+v", respSMS)
	}
	if smsFake.recorded()[0].Form.Get("Channel") != "sms" {
		t.Fatalf("form = %v", smsFake.recorded()[0].Form)
	}
}

func TestCheckVerification(t *testing.T) {
	cases := []struct {
		name     string
		response fakeResponse
		wantErr  error
	}{
		{"approved", fakeResponse{200, `{"status":"approved"}`}, nil},
		{"pending", fakeResponse{200, `{"status":"pending"}`}, ErrInvalidCode},
		{"not found", fakeResponse{404, `{"code":20404,"message":"not found","status":404}`}, ErrInvalidCode},
		{"too many attempts", fakeResponse{429, `{"code":60202,"message":"max attempts","status":429}`}, ErrMaxAttempts},
		{"server error", fakeResponse{500, `{"code":20500,"message":"boom","status":500}`}, errors.New("boom")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			service, _ := newTestService(t, map[string]fakeResponse{"POST " + checkPath(): tc.response})
			err := service.Check(t.Context(), CheckRequest{
				Destination: "+5511999994321",
				Code:        "123456",
			})
			if tc.wantErr == nil && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tc.wantErr != nil {
				if tc.wantErr.Error() == "boom" && err == nil {
					t.Fatal("expected server error")
				} else if tc.wantErr != nil && tc.wantErr.Error() != "boom" && !errors.Is(err, tc.wantErr) {
					t.Fatalf("got %v, want %v", err, tc.wantErr)
				}
			}
		})
	}
}

func TestMaskPhone(t *testing.T) {
	if got := MaskPhone("+5511999994321"); got != "+55•••••••4321" {
		t.Fatalf("got %q", got)
	}
	if got := MaskPhone("+1234"); got != "•••••" {
		t.Fatalf("short phone = %q", got)
	}
}

func TestParseTOTPState(t *testing.T) {
	jsonRaw := `{"identity":"abc","factor_sid":"def"}`
	data, err := ParseTOTPState(jsonRaw)
	if err != nil || data.Identity != "abc" || data.FactorSID != "def" {
		t.Fatalf("failed parsing json: %v, %+v", err, data)
	}

	b64Raw := "eyJpZGVudGl0eSI6ImFiYyIsImZhY3Rvcl9zaWQiOiJkZWYifQ=="
	data2, err := ParseTOTPState(b64Raw)
	if err != nil || data2.Identity != "abc" || data2.FactorSID != "def" {
		t.Fatalf("failed parsing b64: %v, %+v", err, data2)
	}

	if _, err := ParseTOTPState("invalid"); err == nil {
		t.Fatal("expected error on invalid state")
	}
}

func TestContextCancellation(t *testing.T) {
	service, _ := newTestService(t, nil)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	err := service.Check(ctx, CheckRequest{Destination: "+5511999994321", Code: "123456"})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v, want context.Canceled", err)
	}
}

func TestTOTPErrorsAreRedacted(t *testing.T) {
	path := servicePath("/Entities/" + IdentityFor(testDID) + "/Factors/YF1")
	service, _ := newTestService(t, map[string]fakeResponse{
		"POST " + path: {500, `{"code":20500,"message":"echo did:plc:abcdefghijklmnop","status":500}`},
	})
	_, err := service.ConfirmTOTP(t.Context(), TOTPConfirmRequest{Identity: testDID, FactorSID: "YF1", Code: "123456"})
	if err == nil || strings.Contains(err.Error(), "did:plc") {
		t.Fatalf("err = %v, want a redacted error", err)
	}
}
