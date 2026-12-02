// Package twilioverify is the Go core of verify-element: verification
// backed by Twilio Verify, with authenticator-app codes (TOTP) managed by
// Twilio and one-time codes delivered over WhatsApp or SMS, plus an optional
// server-to-server HTTP API.
//
// Twilio only ever receives a SHA-256 digest of account identities (DID or any
// opaque user ID), never raw IDs. Phone numbers are sent to Twilio for
// message-based methods so Twilio can deliver the verification message.
package twilioverify

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/twilio/twilio-go"
	"github.com/twilio/twilio-go/client"
	verifyv2 "github.com/twilio/twilio-go/rest/verify/v2"
)

// ProviderName is the stable name used by integrations.
const ProviderName = "twilio"

const defaultTimeout = 15 * time.Second

const (
	statusApproved = "approved"
	statusVerified = "verified"
)

// Twilio error codes returned when a code check cannot succeed.
const (
	errorCodeNotFound         = 20404
	errorCodeInvalidParameter = 60200
	errorCodeMaxAttempts      = 60202
)

// Common sentinel errors returned by this package.
var (
	ErrInvalidCode        = errors.New("twilioverify: invalid code")
	ErrInvalidDestination = errors.New("twilioverify: invalid destination")
	ErrUnsupportedMethod  = errors.New("twilioverify: unsupported method")
	ErrMaxAttempts        = errors.New("twilioverify: max attempts reached")
	ErrInvalidTOTPState   = errors.New("twilioverify: invalid totp state")
)

// Service interacts with the Twilio Verify API.
type Service struct {
	api        *verifyv2.ApiService
	serviceSID string
	methods    []string
}

// New builds a Service. It makes no network calls.
func New(config Config) (*Service, error) {
	if err := config.validate(); err != nil {
		return nil, err
	}
	username, password := config.AccountSID, config.AuthToken
	if config.APIKey != "" {
		username, password = config.APIKey, config.APISecret
	}
	httpClient := config.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: defaultTimeout}
	}
	baseClient := &client.Client{
		Credentials: client.NewCredentials(username, password),
		HTTPClient:  httpClient,
	}
	baseClient.SetAccountSid(config.AccountSID)
	rest := twilio.NewRestClientWithParams(twilio.ClientParams{Client: baseClient})
	return &Service{api: rest.VerifyV2, serviceSID: config.ServiceSID, methods: config.Methods}, nil
}

// Name returns the stable provider name.
func (s *Service) Name() string { return ProviderName }

// Methods returns the list of supported methods.
func (s *Service) Methods() []string { return slices.Clone(s.methods) }

// Supports reports whether the method is enabled on this service.
func (s *Service) Supports(method string) bool {
	return slices.Contains(s.methods, strings.ToLower(strings.TrimSpace(method)))
}

// IdentityFor derives the Twilio entity identity (SHA-256 hex digest)
// from a DID or any opaque user ID so raw identifiers are never shared with Twilio.
func IdentityFor(id string) string {
	digest := sha256.Sum256([]byte(id))
	return hex.EncodeToString(digest[:])
}

// MaskPhone masks a phone number, preserving the prefix and last 4 digits: +55•••••••4321.
func MaskPhone(phone string) string {
	const visiblePrefix, visibleSuffix = 3, 4
	if len(phone) <= visiblePrefix+visibleSuffix {
		return strings.Repeat("•", len(phone))
	}
	hidden := len(phone) - visiblePrefix - visibleSuffix
	return phone[:visiblePrefix] + strings.Repeat("•", hidden) + phone[len(phone)-visibleSuffix:]
}

// call runs a blocking SDK call so that it returns as soon as ctx is done.
func call[T any](ctx context.Context, operation func() (T, error)) (T, error) {
	var zero T
	if err := ctx.Err(); err != nil {
		return zero, err
	}
	type outcome struct {
		value T
		err   error
	}
	results := make(chan outcome, 1)
	go func() {
		value, err := operation()
		results <- outcome{value, err}
	}()
	select {
	case result := <-results:
		return result.value, result.err
	case <-ctx.Done():
		return zero, ctx.Err()
	}
}

func isStatus(err error, status int) bool {
	var restError *client.TwilioRestError
	return errors.As(err, &restError) && restError.Status == status
}

// isRateLimited reports whether Twilio refused the request for too many
// attempts, either checks (60202) or sends (60203, HTTP 429).
func isRateLimited(err error) bool {
	var restError *client.TwilioRestError
	return errors.As(err, &restError) &&
		(restError.Code == errorCodeMaxAttempts || restError.Status == http.StatusTooManyRequests)
}

// isRejectedCode reports whether Twilio answered a code check with an error
// that means the code cannot be accepted, as opposed to an internal service failure.
func isRejectedCode(err error) bool {
	var restError *client.TwilioRestError
	if !errors.As(err, &restError) {
		return false
	}
	switch restError.Code {
	case errorCodeNotFound, errorCodeInvalidParameter, errorCodeMaxAttempts:
		return true
	}
	return false
}

func stringValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func wrap(operation string, err error) error {
	return fmt.Errorf("twilioverify: %s: %w", operation, err)
}

// redacted drops the message of Twilio API errors, which can echo the phone
// number, keeping only the HTTP status and Twilio error code.
func redacted(err error) error {
	var restError *client.TwilioRestError
	if errors.As(err, &restError) {
		return fmt.Errorf("twilio status %d, error code %d", restError.Status, restError.Code)
	}
	return err
}
