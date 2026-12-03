package response

import "github.com/gin-gonic/gin"

func OK(c *gin.Context, data any) { c.JSON(200, gin.H{"code": 0, "data": data, "msg": "success"}) }
func Fail(c *gin.Context, status, code int, message string) {
	c.JSON(status, gin.H{"code": code, "data": nil, "msg": message})
}
