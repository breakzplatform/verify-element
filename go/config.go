package twilioverify

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
)

// Supported verification methods.
const (
	MethodTOTP     = "totp"
	MethodWhatsApp = "whatsapp"
	MethodSMS      = "sms"
)

// Config configures the Twilio Verify service. Authenticate with either
// AuthToken or APIKey plus APISecret; AccountSID is always required.
type Config struct {
	AccountSID string
	AuthToken  string
	APIKey     string
	APISecret  string
	ServiceSID string
	// Methods to offer, preferred first. Defaults to totp and whatsapp.
	Methods []string
	// HTTPClient is optional; it defaults to a client with a 15 second timeout.
	HTTPClient *http.Client
}

// ConfigFromEnv reads TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN or
// TWILIO_API_KEY with TWILIO_API_SECRET, TWILIO_VERIFY_SERVICE_SID and
// TWILIO_VERIFY_METHODS (comma separated, default "totp,whatsapp").
func ConfigFromEnv() (Config, error) {
	return ConfigFromLookup(os.Getenv)
}

// ConfigFromLookup is ConfigFromEnv with a custom variable source, so
// integrations can rename or override variables.
func ConfigFromLookup(lookup func(string) string) (Config, error) {
	config := Config{
		AccountSID: strings.TrimSpace(lookup("TWILIO_ACCOUNT_SID")),
		AuthToken:  strings.TrimSpace(lookup("TWILIO_AUTH_TOKEN")),
		APIKey:     strings.TrimSpace(lookup("TWILIO_API_KEY")),
		APISecret:  strings.TrimSpace(lookup("TWILIO_API_SECRET")),
		ServiceSID: strings.TrimSpace(lookup("TWILIO_VERIFY_SERVICE_SID")),
	}
	for _, method := range strings.Split(lookup("TWILIO_VERIFY_METHODS"), ",") {
		if method = strings.ToLower(strings.TrimSpace(method)); method != "" {
			config.Methods = append(config.Methods, method)
		}
	}
	if err := config.validate(); err != nil {
		return Config{}, err
	}
	return config, nil
}

// validate checks the config and fills in the default methods.
func (c *Config) validate() error {
	if c.AccountSID == "" {
		return errors.New("twilioverify: account SID is required")
	}
	if c.ServiceSID == "" {
		return errors.New("twilioverify: verify service SID is required")
	}
	hasToken := c.AuthToken != ""
	hasKey := c.APIKey != "" || c.APISecret != ""
	switch {
	case hasToken && hasKey:
		return errors.New("twilioverify: set either an auth token or an API key and secret, not both")
	case hasKey && (c.APIKey == "" || c.APISecret == ""):
		return errors.New("twilioverify: API key and API secret must be set together")
	case !hasToken && !hasKey:
		return errors.New("twilioverify: an auth token or an API key and secret is required")
	}
	if len(c.Methods) == 0 {
		c.Methods = []string{MethodTOTP, MethodWhatsApp}
	}
	seen := map[string]bool{}
	for _, method := range c.Methods {
		if method != MethodTOTP && method != MethodWhatsApp && method != MethodSMS {
			return fmt.Errorf("twilioverify: unknown method %q", method)
		}
		if seen[method] {
			return fmt.Errorf("twilioverify: duplicate method %q", method)
		}
		seen[method] = true
	}
	c.Methods = slices.Clone(c.Methods)
	return nil
}
