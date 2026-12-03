package v1

import (
	"errors"
	"log/slog"
	"net/http"

	"gearing-gva/model"
	"gearing-gva/response"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

type AdminAPI struct{ service *service.ToolService }

func NewAdminAPI(toolService *service.ToolService) *AdminAPI { return &AdminAPI{service: toolService} }

func (a *AdminAPI) Manifest(c *gin.Context) {
	manifest, err := a.service.Snapshot()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, 50001, "route configuration unavailable")
		return
	}
	response.OK(c, manifest)
}

func (a *AdminAPI) UpdatePublicOrigin(c *gin.Context) {
	var request struct {
		PublicOrigin *string `json:"publicOrigin" binding:"required"`
	}
	if err := c.ShouldBindJSON(&request); err != nil || request.PublicOrigin == nil {
		response.Fail(c, http.StatusBadRequest, 40004, "invalid public origin payload")
		return
	}
	if err := a.service.UpdatePublicOrigin(*request.PublicOrigin); err != nil {
		writeAdminError(c, err)
		return
	}
	manifest, err := a.service.Snapshot()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, 50001, "route configuration unavailable")
		return
	}
	response.OK(c, model.PublicOriginSettings{PublicOrigin: manifest.PublicOrigin})
}

func (a *AdminAPI) UpsertContext(c *gin.Context) {
	var context model.ToolContext
	if err := c.ShouldBindJSON(&context); err != nil {
		response.Fail(c, http.StatusBadRequest, 40001, "invalid context payload")
		return
	}
	context.ContextKey = c.Param("key")
	if err := a.service.UpsertContext(context); err != nil {
		writeAdminError(c, err)
		return
	}
	response.OK(c, gin.H{"contextKey": context.ContextKey})
}

func (a *AdminAPI) DeleteContext(c *gin.Context) {
	if err := a.service.DeleteContext(c.Param("key")); err != nil {
		writeAdminError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (a *AdminAPI) UpsertTool(c *gin.Context) {
	var tool model.ToolMapping
	if err := c.ShouldBindJSON(&tool); err != nil {
		response.Fail(c, http.StatusBadRequest, 40002, "invalid tool payload")
		return
	}
	tool.Slug = c.Param("slug")
	if err := a.service.UpsertTool(c.Param("key"), tool); err != nil {
		writeAdminError(c, err)
		return
	}
	response.OK(c, gin.H{"contextKey": c.Param("key"), "slug": tool.Slug})
}

func (a *AdminAPI) DeleteTool(c *gin.Context) {
	if err := a.service.DeleteTool(c.Param("key"), c.Param("slug")); err != nil {
		writeAdminError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func writeAdminError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrContextNotFound), errors.Is(err, service.ErrToolNotFound):
		response.Fail(c, http.StatusNotFound, 40401, err.Error())
	case errors.Is(err, service.ErrConflict):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	case errors.Is(err, service.ErrInvalidRoute):
		response.Fail(c, http.StatusBadRequest, 40003, "route configuration is invalid")
	default:
		slog.Error("admin route operation failed", "error", err)
		response.Fail(c, http.StatusInternalServerError, 50001, "route configuration unavailable")
	}
}
