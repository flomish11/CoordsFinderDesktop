package main

import (
	_ "embed"
	"os/exec"
)

//go:embed linuxcf
var engine []byte

func hide(cmd *exec.Cmd) {}
