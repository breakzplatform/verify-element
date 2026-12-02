package twilioverify

import (
	"context"
	"net/http"
	"regexp"
	"strings"

	verifyv2 "github.com/twilio/twilio-go/rest/verify/v2"
)

var e164Pattern = regexp.MustCompile(`^\+[1-9]\d{7,14}$`)

// ValidateE164 reports whether phone is in E.164 format.
func ValidateE164(phone string) bool {
	return e164Pattern.MatchString(strings.TrimSpace(phone))
}

// StartRequest defines parameters to start a message-based verification.
type StartRequest struct {
	Method      string `json:"method"`
	Destination string `json:"destination"`
	Identity    string `json:"identity,omitempty"`
}

// StartResponse contains the result of starting a verification.
type StartResponse struct {
	Method      string `json:"method"`
	Destination string `json:"destination"`
	Status      string `json:"status"`
}

// CheckRequest defines parameters to check a verification code.
type CheckRequest struct {
	Destination string `json:"destination"`
	Code        string `json:"code"`
}

// Start begins a verification for WhatsApp or SMS.
func (s *Service) Start(ctx context.Context, req StartRequest) (*StartResponse, error) {
	method := strings.ToLower(strings.TrimSpace(req.Method))
	if method == "" {
		method = MethodWhatsApp
	}
	if !s.Supports(method) || (method != MethodWhatsApp && method != MethodSMS) {
		return nil, ErrUnsupportedMethod
	}
	phone := strings.TrimSpace(req.Destination)
	if !ValidateE164(phone) {
		return nil, ErrInvalidDestination
	}
	_, err := call(ctx, func() (*verifyv2.VerifyV2Verification, error) {
		params := new(verifyv2.CreateVerificationParams).SetTo(phone).SetChannel(method)
		return s.api.CreateVerification(s.serviceSID, params)
	})
	if err != nil {
		if isRateLimited(err) {
			return nil, ErrMaxAttempts
		}
		if isStatus(err, http.StatusBadRequest) {
			return nil, ErrInvalidDestination
		}
		return nil, wrap("start verification", redacted(err))
	}
	return &StartResponse{
		Method:      method,
		Destination: MaskPhone(phone),
		Status:      "pending",
	}, nil
}

// Check verifies a code sent to a destination.
func (s *Service) Check(ctx context.Context, req CheckRequest) error {
	phone := strings.TrimSpace(req.Destination)
	if !ValidateE164(phone) {
		return ErrInvalidDestination
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		return ErrInvalidCode
	}
	check, err := call(ctx, func() (*verifyv2.VerifyV2VerificationCheck, error) {
		params := new(verifyv2.CreateVerificationCheckParams).SetTo(phone).SetCode(code)
		return s.api.CreateVerificationCheck(s.serviceSID, params)
	})
	if err != nil {
		if isRateLimited(err) {
			return ErrMaxAttempts
		}
		if isRejectedCode(err) || isStatus(err, http.StatusNotFound) {
			return ErrInvalidCode
		}
		return wrap("check verification", redacted(err))
	}
	if stringValue(check.Status) != statusApproved {
		return ErrInvalidCode
	}
	return nil
}

// StartVerification is a convenience method to start a verification for a phone number.
func (s *Service) StartVerification(ctx context.Context, phone string, method ...string) error {
	m := MethodWhatsApp
	if len(method) > 0 && method[0] != "" {
		m = method[0]
	}
	_, err := s.Start(ctx, StartRequest{
		Method:      m,
		Destination: phone,
	})
	return err
}

// CheckVerification is a convenience method to check a verification for a phone number.
func (s *Service) CheckVerification(ctx context.Context, phone, code string) error {
	return s.Check(ctx, CheckRequest{
		Destination: phone,
		Code:        code,
	})
}
