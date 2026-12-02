package twilioverify

import (
	"slices"
	"testing"
)

func lookupFrom(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestConfigFromEnv(t *testing.T) {
	t.Run("auth token with default methods", func(t *testing.T) {
		config, err := ConfigFromLookup(lookupFrom(map[string]string{
			"TWILIO_ACCOUNT_SID":        testAccountSID,
			"TWILIO_AUTH_TOKEN":         "token",
			"TWILIO_VERIFY_SERVICE_SID": testServiceSID,
		}))
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(config.Methods, []string{"totp", "whatsapp"}) {
			t.Fatalf("methods = %v", config.Methods)
		}
	})
	t.Run("api key with custom methods including sms", func(t *testing.T) {
		config, err := ConfigFromLookup(lookupFrom(map[string]string{
			"TWILIO_ACCOUNT_SID":        testAccountSID,
			"TWILIO_API_KEY":            "SKxxxx",
			"TWILIO_API_SECRET":         "secret",
			"TWILIO_VERIFY_SERVICE_SID": testServiceSID,
			"TWILIO_VERIFY_METHODS":     " WhatsApp , sms ",
		}))
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(config.Methods, []string{"whatsapp", "sms"}) {
			t.Fatalf("methods = %v", config.Methods)
		}
	})
}

func TestConfigValidation(t *testing.T) {
	valid := Config{AccountSID: testAccountSID, AuthToken: "t", ServiceSID: testServiceSID}
	cases := map[string]func(*Config){
		"missing account":     func(c *Config) { c.AccountSID = "" },
		"missing service":     func(c *Config) { c.ServiceSID = "" },
		"missing credentials": func(c *Config) { c.AuthToken = "" },
		"token and key":       func(c *Config) { c.APIKey, c.APISecret = "k", "s" },
		"key without secret":  func(c *Config) { c.AuthToken, c.APIKey = "", "k" },
		"unknown method":      func(c *Config) { c.Methods = []string{"carrier_pigeon"} },
		"duplicate method":    func(c *Config) { c.Methods = []string{"totp", "totp"} },
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			config := valid
			mutate(&config)
			if _, err := New(config); err == nil {
				t.Fatal("expected an error")
			}
		})
	}
}

func TestAPIKeyAuthentication(t *testing.T) {
	fake, httpClient := newFakeTwilio(t, map[string]fakeResponse{
		"POST " + servicePath("/Verifications"): {201, `{"sid":"VE1","status":"pending"}`},
	})
	service, err := New(Config{
		AccountSID: testAccountSID, APIKey: "SKkey", APISecret: "secret",
		ServiceSID: testServiceSID, HTTPClient: httpClient,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.StartVerification(t.Context(), "+5511999994321"); err != nil {
		t.Fatal(err)
	}
	request := fake.recorded()[0]
	if request.Username != "SKkey" || request.Password != "secret" {
		t.Fatalf("basic auth = %q:%q", request.Username, request.Password)
	}
}

func TestConfigFromEnvReadsProcessEnvironment(t *testing.T) {
	t.Setenv("TWILIO_ACCOUNT_SID", testAccountSID)
	t.Setenv("TWILIO_AUTH_TOKEN", "token")
	t.Setenv("TWILIO_VERIFY_SERVICE_SID", testServiceSID)
	t.Setenv("TWILIO_VERIFY_METHODS", " SMS , totp ")
	config, err := ConfigFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(config.Methods, []string{"sms", "totp"}) {
		t.Fatalf("methods = %v", config.Methods)
	}
}
