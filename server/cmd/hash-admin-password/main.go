package main

import (
	"bytes"
	"fmt"
	"os"

	"golang.org/x/crypto/bcrypt"
	"golang.org/x/term"
)

func main() {
	fmt.Fprint(os.Stderr, "请输入管理员密码（12-72 个 UTF-8 字节）：")
	password, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		fmt.Fprintln(os.Stderr, "无法安全读取密码")
		os.Exit(1)
	}
	fmt.Fprint(os.Stderr, "请再次输入管理员密码：")
	confirmation, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil || !bytes.Equal(password, confirmation) {
		fmt.Fprintln(os.Stderr, "两次输入不一致")
		os.Exit(1)
	}
	if len(password) < 12 || len(password) > 72 {
		fmt.Fprintln(os.Stderr, "密码长度必须为 12-72 个 UTF-8 字节")
		os.Exit(1)
	}
	hash, err := bcrypt.GenerateFromPassword(password, bcrypt.DefaultCost)
	clear(password)
	clear(confirmation)
	if err != nil {
		fmt.Fprintln(os.Stderr, "密码哈希生成失败")
		os.Exit(1)
	}
	fmt.Println(string(hash))
}
