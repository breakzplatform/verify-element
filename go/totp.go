package twilioverify

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	verifyv2 "github.com/twilio/twilio-go/rest/verify/v2"
)

// TOTPData represents the opaque state of an enrolled TOTP factor.
type TOTPData struct {
	Identity  string `json:"identity"`
	FactorSID string `json:"factor_sid"`
}

// TOTPEnrollRequest defines parameters to enroll a new TOTP factor.
type TOTPEnrollRequest struct {
	Identity    string `json:"identity"`
	Issuer      string `json:"issuer,omitempty"`
	AccountName string `json:"account_name,omitempty"`
}

// TOTPEnrollResponse contains the enrolled TOTP details.
type TOTPEnrollResponse struct {
	OTPAuthURI string `json:"otpauth_uri"`
	Secret     string `json:"secret"`
	State      string `json:"state"`
	RawState   []byte `json:"-"`
}

// TOTPConfirmRequest defines parameters to confirm TOTP enrollment.
type TOTPConfirmRequest struct {
	State     string `json:"state,omitempty"`
	Identity  string `json:"identity,omitempty"`
	FactorSID string `json:"factor_sid,omitempty"`
	Code      string `json:"code"`
}

// TOTPConfirmResponse contains the confirmation result.
type TOTPConfirmResponse struct {
	Status    string `json:"status"`
	State     string `json:"state"`
	Identity  string `json:"identity"`
	FactorSID string `json:"factor_sid"`
	RawState  []byte `json:"-"`
}

// TOTPCheckRequest defines parameters to verify a TOTP code.
type TOTPCheckRequest struct {
	State     string `json:"state,omitempty"`
	Identity  string `json:"identity,omitempty"`
	FactorSID string `json:"factor_sid,omitempty"`
	Code      string `json:"code"`
}

// EnrollTOTP initiates enrollment of an authenticator-app TOTP factor.
func (s *Service) EnrollTOTP(ctx context.Context, req TOTPEnrollRequest) (*TOTPEnrollResponse, error) {
	if !s.Supports(MethodTOTP) {
		return nil, ErrUnsupportedMethod
	}
	id := strings.TrimSpace(req.Identity)
	if id == "" {
		return nil, errors.New("twilioverify: identity is required")
	}
	identity := IdentityFor(id)

	_, err := call(ctx, func() (*verifyv2.VerifyV2Entity, error) {
		return s.api.CreateEntity(s.serviceSID, new(verifyv2.CreateEntityParams).SetIdentity(identity))
	})
	if err != nil && !isStatus(err, http.StatusConflict) {
		return nil, wrap("create entity", redacted(err))
	}

	// The friendly name is the identity digest prefix, not the account name,
	// so user handles never reach Twilio.
	newFactor, err := call(ctx, func() (*verifyv2.VerifyV2NewFactor, error) {
		params := new(verifyv2.CreateNewFactorParams).
			SetFriendlyName(identity[:16]).
			SetFactorType("totp")
		return s.api.CreateNewFactor(s.serviceSID, identity, params)
	})
	if err != nil {
		return nil, wrap("create factor", redacted(err))
	}

	binding := bindingValues(newFactor.Binding)
	secret, _ := binding["secret"].(string)
	twilioURI, _ := binding["uri"].(string)
	factorSID := stringValue(newFactor.Sid)
	if secret == "" || factorSID == "" {
		return nil, errors.New("twilioverify: factor response is missing the secret or SID")
	}
	data := TOTPData{Identity: identity, FactorSID: factorSID}
	rawState, err := json.Marshal(data)
	if err != nil {
		return nil, err
	}
	return &TOTPEnrollResponse{
		OTPAuthURI: buildOTPAuthURI(req.Issuer, req.AccountName, secret, twilioURI),
		Secret:     secret,
		State:      string(rawState),
		RawState:   rawState,
	}, nil
}

// ConfirmTOTP verifies the first code to activate a TOTP factor.
func (s *Service) ConfirmTOTP(ctx context.Context, req TOTPConfirmRequest) (*TOTPConfirmResponse, error) {
	if !s.Supports(MethodTOTP) {
		return nil, ErrUnsupportedMethod
	}
	data, err := resolveTOTPData(req.State, req.Identity, req.FactorSID)
	if err != nil {
		return nil, err
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		return nil, ErrInvalidCode
	}
	updated, err := call(ctx, func() (*verifyv2.VerifyV2Factor, error) {
		params := new(verifyv2.UpdateFactorParams).SetAuthPayload(code)
		return s.api.UpdateFactor(s.serviceSID, data.Identity, data.FactorSID, params)
	})
	if err != nil {
		if isRateLimited(err) {
			return nil, ErrMaxAttempts
		}
		if isStatus(err, http.StatusBadRequest) && isRejectedCode(err) {
			return nil, ErrInvalidCode
		}
		return nil, wrap("verify factor", redacted(err))
	}
	if stringValue(updated.Status) != statusVerified {
		return nil, ErrInvalidCode
	}
	rawState, _ := json.Marshal(data)
	return &TOTPConfirmResponse{
		Status:    statusVerified,
		State:     string(rawState),
		Identity:  data.Identity,
		FactorSID: data.FactorSID,
		RawState:  rawState,
	}, nil
}

// CheckTOTP checks a TOTP code against an active factor.
func (s *Service) CheckTOTP(ctx context.Context, req TOTPCheckRequest) error {
	if !s.Supports(MethodTOTP) {
		return ErrUnsupportedMethod
	}
	data, err := resolveTOTPData(req.State, req.Identity, req.FactorSID)
	if err != nil {
		return err
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		return ErrInvalidCode
	}
	challenge, err := call(ctx, func() (*verifyv2.VerifyV2Challenge, error) {
		params := new(verifyv2.CreateChallengeParams).
			SetFactorSid(data.FactorSID).
			SetAuthPayload(code)
		return s.api.CreateChallenge(s.serviceSID, data.Identity, params)
	})
	if err != nil {
		if isRateLimited(err) {
			return ErrMaxAttempts
		}
		if isStatus(err, http.StatusBadRequest) && isRejectedCode(err) {
			return ErrInvalidCode
		}
		return wrap("create challenge", redacted(err))
	}
	if stringValue(challenge.Status) != statusApproved {
		return ErrInvalidCode
	}
	return nil
}

// DeleteTOTP removes a TOTP factor from Twilio Verify.
func (s *Service) DeleteTOTP(ctx context.Context, identity, factorSID string) error {
	identity = strings.TrimSpace(identity)
	factorSID = strings.TrimSpace(factorSID)
	if identity == "" || factorSID == "" {
		return errors.New("twilioverify: identity and factor_sid are required")
	}
	if len(identity) != 64 || !isHex(identity) {
		identity = IdentityFor(identity)
	}
	_, err := call(ctx, func() (struct{}, error) {
		return struct{}{}, s.api.DeleteFactor(s.serviceSID, identity, factorSID)
	})
	if err != nil && !isStatus(err, http.StatusNotFound) {
		return wrap("delete factor", redacted(err))
	}
	return nil
}

// ParseTOTPState parses an opaque state string into TOTPData.
// Supports raw JSON, base64-encoded JSON, or URL-safe base64.
func ParseTOTPState(raw string) (TOTPData, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return TOTPData{}, fmt.Errorf("%w: empty", ErrInvalidTOTPState)
	}
	var data TOTPData
	if err := json.Unmarshal([]byte(raw), &data); err == nil && data.Identity != "" && data.FactorSID != "" {
		return data, nil
	}
	if decoded, err := base64.StdEncoding.DecodeString(raw); err == nil {
		if err := json.Unmarshal(decoded, &data); err == nil && data.Identity != "" && data.FactorSID != "" {
			return data, nil
		}
	}
	if decoded, err := base64.RawURLEncoding.DecodeString(raw); err == nil {
		if err := json.Unmarshal(decoded, &data); err == nil && data.Identity != "" && data.FactorSID != "" {
			return data, nil
		}
	}
	return TOTPData{}, ErrInvalidTOTPState
}

func resolveTOTPData(state, identity, factorSID string) (TOTPData, error) {
	if strings.TrimSpace(state) != "" {
		return ParseTOTPState(state)
	}
	identity = strings.TrimSpace(identity)
	factorSID = strings.TrimSpace(factorSID)
	if identity == "" || factorSID == "" {
		return TOTPData{}, fmt.Errorf("%w: missing state or identity/factor_sid", ErrInvalidTOTPState)
	}
	if len(identity) != 64 || !isHex(identity) {
		identity = IdentityFor(identity)
	}
	return TOTPData{Identity: identity, FactorSID: factorSID}, nil
}

func buildOTPAuthURI(issuer, accountName, secret, fallback string) string {
	if accountName == "" && fallback != "" {
		return fallback
	}
	label := url.PathEscape(accountName)
	if issuer != "" {
		label = url.PathEscape(issuer) + ":" + label
	}
	query := url.Values{}
	query.Set("secret", secret)
	if issuer != "" {
		query.Set("issuer", issuer)
	}
	query.Set("algorithm", "SHA1")
	query.Set("digits", "6")
	query.Set("period", "30")
	return "otpauth://totp/" + label + "?" + query.Encode()
}

func bindingValues(binding *interface{}) map[string]interface{} {
	if binding == nil {
		return nil
	}
	values, _ := (*binding).(map[string]interface{})
	return values
}

func isHex(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}
