package v1

import (
	"errors"
	"net/http"

	"gearing-gva/response"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

type ToolAPI struct{ service *service.ToolService }

func NewToolAPI(toolService *service.ToolService) *ToolAPI { return &ToolAPI{service: toolService} }

func (a *ToolAPI) Contexts(c *gin.Context) {
	contexts, version, publicOrigin, err := a.service.Contexts()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, 50001, "route configuration unavailable")
		return
	}
	response.OK(c, gin.H{"list": contexts, "total": len(contexts), "version": version, "publicOrigin": publicOrigin})
}

func (a *ToolAPI) Context(c *gin.Context) {
	context, version, publicOrigin, err := a.service.Context(c.Param("key"))
	if errors.Is(err, service.ErrContextNotFound) {
		response.Fail(c, http.StatusNotFound, 40401, "tool context not found")
		return
	}
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, 50001, "route configuration unavailable")
		return
	}
	response.OK(c, gin.H{"context": context, "version": version, "publicOrigin": publicOrigin})
}
