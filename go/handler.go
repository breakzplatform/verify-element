package twilioverify

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

const maxRequestBodyBytes = 64 * 1024 // 64 KB

// JSONError is the body of every API error response.
type JSONError struct {
	Error   string `json:"error"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// WriteJSON writes data as a JSON response with the given status.
func WriteJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

// WriteError writes a JSONError response.
func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, JSONError{
		Error:   code,
		Code:    code,
		Message: message,
	})
}

// WriteServiceError maps an error returned by Service to an API error response.
func WriteServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrInvalidCode):
		WriteError(w, http.StatusBadRequest, "invalid_code", "invalid verification code")
	case errors.Is(err, ErrInvalidDestination):
		WriteError(w, http.StatusBadRequest, "invalid_destination", "invalid destination phone number")
	case errors.Is(err, ErrUnsupportedMethod):
		WriteError(w, http.StatusBadRequest, "unsupported_method", "unsupported verification method")
	case errors.Is(err, ErrInvalidTOTPState):
		WriteError(w, http.StatusBadRequest, "invalid_state", "invalid totp state")
	case errors.Is(err, ErrMaxAttempts):
		WriteError(w, http.StatusTooManyRequests, "max_attempts", "maximum verification attempts exceeded")
	default:
		WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
	}
}

// DecodeJSON decodes a size-limited JSON request body into dst. On failure it
// writes the error response and returns false.
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			WriteError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds size limit")
			return false
		}
		WriteError(w, http.StatusBadRequest, "bad_request", "invalid request body")
		return false
	}
	return true
}

// NewHandler returns an http.Handler serving GET /healthz and the /v1 Verify
// API behind Bearer authentication.
func NewHandler(svc *Service, token string) http.Handler {
	mux := http.NewServeMux()
	RegisterRoutes(mux, svc)
	return RequireBearer(token, mux)
}

// RegisterRoutes adds GET /healthz and the /v1 Verify API routes to mux, so
// integrations can serve their own routes next to them.
func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	mux.HandleFunc("POST /v1/start", func(w http.ResponseWriter, r *http.Request) {
		var req StartRequest
		if !DecodeJSON(w, r, &req) {
			return
		}
		resp, err := svc.Start(r.Context(), req)
		if err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /v1/check", func(w http.ResponseWriter, r *http.Request) {
		var req CheckRequest
		if !DecodeJSON(w, r, &req) {
			return
		}
		if err := svc.Check(r.Context(), req); err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]string{"status": "approved"})
	})

	mux.HandleFunc("POST /v1/totp/enroll", func(w http.ResponseWriter, r *http.Request) {
		var req TOTPEnrollRequest
		if !DecodeJSON(w, r, &req) {
			return
		}
		if strings.TrimSpace(req.Identity) == "" {
			WriteError(w, http.StatusBadRequest, "bad_request", "identity is required")
			return
		}
		resp, err := svc.EnrollTOTP(r.Context(), req)
		if err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /v1/totp/confirm", func(w http.ResponseWriter, r *http.Request) {
		var req TOTPConfirmRequest
		if !DecodeJSON(w, r, &req) {
			return
		}
		resp, err := svc.ConfirmTOTP(r.Context(), req)
		if err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /v1/totp/check", func(w http.ResponseWriter, r *http.Request) {
		var req TOTPCheckRequest
		if !DecodeJSON(w, r, &req) {
			return
		}
		if err := svc.CheckTOTP(r.Context(), req); err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]string{"status": "approved"})
	})

	handleDeleteTOTP := func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
		var req struct {
			State     string `json:"state"`
			Identity  string `json:"identity"`
			FactorSID string `json:"factor_sid"`
		}
		// The body is optional on DELETE.
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
			WriteError(w, http.StatusBadRequest, "bad_request", "invalid request body")
			return
		}
		identity := req.Identity
		factorSID := req.FactorSID
		if req.State != "" {
			data, err := ParseTOTPState(req.State)
			if err != nil {
				WriteError(w, http.StatusBadRequest, "bad_request", "invalid totp state")
				return
			}
			identity = data.Identity
			factorSID = data.FactorSID
		}
		if identity == "" || factorSID == "" {
			WriteError(w, http.StatusBadRequest, "bad_request", "identity and factor_sid or state required")
			return
		}
		if err := svc.DeleteTOTP(r.Context(), identity, factorSID); err != nil {
			WriteServiceError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	}

	mux.HandleFunc("DELETE /v1/totp", handleDeleteTOTP)
	mux.HandleFunc("POST /v1/totp/delete", handleDeleteTOTP)
}

// RequireBearer wraps next so every path except /healthz needs
// "Authorization: Bearer <token>". The token is compared in constant time, and
// an empty token rejects every request instead of accepting an empty Bearer.
func RequireBearer(token string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}
		if token == "" {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "unauthorized")
			return
		}
		authHeader := r.Header.Get("Authorization")
		if !strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
			w.Header().Set("WWW-Authenticate", "Bearer")
			WriteError(w, http.StatusUnauthorized, "unauthorized", "missing or invalid authorization header")
			return
		}
		providedToken := strings.TrimSpace(authHeader[len("bearer "):])
		if subtle.ConstantTimeCompare([]byte(providedToken), []byte(token)) != 1 {
			w.Header().Set("WWW-Authenticate", "Bearer")
			WriteError(w, http.StatusUnauthorized, "unauthorized", "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}
