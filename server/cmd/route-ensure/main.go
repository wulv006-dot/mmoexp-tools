// Command route-ensure 是一个部署期一次性配置迁移工具。
//
// 它把一份“目标上下文清单”按 contextKey 合并进现有路由清单：已存在的上下文整体
// 替换其工具列表，不存在的上下文追加；其它上下文保持原样。用于在发布时把某个
// 活动页路由从历史配置（例如指向自身的代理）对齐为静态挂载，而不触碰无关路由。
//
// 用法：route-ensure <ensureFile> <dataFile>
//
// 语义与安全：
//   - 只有内容确实变化时才写回，并先生成带时间戳的备份；
//   - 只按 contextKey 替换对应上下文，绝不整体覆盖其它上下文；
//   - 迁移本身幂等；配合 entrypoint 的一次性标记避免每次启动都重跑。
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"time"

	"gearing-gva/model"
)

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: route-ensure <ensureFile> <dataFile>")
		os.Exit(2)
	}
	ensureFile, dataFile := os.Args[1], os.Args[2]

	ensureData, err := os.ReadFile(ensureFile)
	if err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: read ensure file: %v\n", err)
		os.Exit(1)
	}
	var ensure model.RouteManifest
	if err := json.Unmarshal(ensureData, &ensure); err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: decode ensure file: %v\n", err)
		os.Exit(1)
	}

	info, err := os.Stat(dataFile)
	if err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: stat data file: %v\n", err)
		os.Exit(1)
	}
	data, err := os.ReadFile(dataFile)
	if err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: read data file: %v\n", err)
		os.Exit(1)
	}
	var manifest model.RouteManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: decode data file: %v\n", err)
		os.Exit(1)
	}

	changed := false
	for _, ensureContext := range ensure.Contexts {
		ensureEncoded, err := json.Marshal(ensureContext)
		if err != nil {
			fmt.Fprintf(os.Stderr, "route-ensure: encode ensure context: %v\n", err)
			os.Exit(1)
		}
		replaced := false
		for index := range manifest.Contexts {
			if manifest.Contexts[index].ContextKey != ensureContext.ContextKey {
				continue
			}
			currentEncoded, err := json.Marshal(manifest.Contexts[index])
			if err != nil {
				fmt.Fprintf(os.Stderr, "route-ensure: encode current context: %v\n", err)
				os.Exit(1)
			}
			// 仅在内容确实不同时才替换，保证迁移真正幂等。
			if string(currentEncoded) != string(ensureEncoded) {
				manifest.Contexts[index] = ensureContext
				changed = true
			}
			replaced = true
			break
		}
		if !replaced {
			manifest.Contexts = append(manifest.Contexts, ensureContext)
			changed = true
		}
	}

	if !changed {
		fmt.Println("route-ensure: unchanged")
		return
	}

	backup := fmt.Sprintf("%s.bak-%s", dataFile, time.Now().UTC().Format("20060102T150405Z"))
	if err := os.WriteFile(backup, data, 0o640); err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: write backup: %v\n", err)
		os.Exit(1)
	}
	manifest.Version++
	manifest.UpdatedAt = time.Now().UTC()

	encoded, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: encode manifest: %v\n", err)
		os.Exit(1)
	}
	encoded = append(encoded, '\n')
	if err := os.WriteFile(dataFile, encoded, info.Mode().Perm()); err != nil {
		fmt.Fprintf(os.Stderr, "route-ensure: write data file: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("route-ensure: updated (version=%d, backup=%s)\n", manifest.Version, backup)
}
