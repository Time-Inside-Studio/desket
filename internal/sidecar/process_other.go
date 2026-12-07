//go:build !windows

package sidecar

import "os/exec"

func configureChildProcess(command *exec.Cmd) {
	_ = command
}
