package main

import (
	_ "embed"
	"os/exec"
	"syscall"
)

//go:embed coordsfinder.exe
var engine []byte

func hide(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
