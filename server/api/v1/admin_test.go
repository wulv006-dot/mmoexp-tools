package v1

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

func TestWriteAdminErrorDoesNotExposeInternalDetails(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	writeAdminError(context, errors.New(`open C:\private\routes.json: access denied`))
	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status=%d body=%s", recorder.Code, recorder.Body.String())
	}
	if strings.Contains(recorder.Body.String(), "private") || strings.Contains(recorder.Body.String(), "access denied") {
		t.Fatalf("internal error leaked: %s", recorder.Body.String())
	}

	recorder = httptest.NewRecorder()
	context, _ = gin.CreateTestContext(recorder)
	writeAdminError(context, service.ErrInvalidRoute)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("validation status=%d body=%s", recorder.Code, recorder.Body.String())
	}
}
