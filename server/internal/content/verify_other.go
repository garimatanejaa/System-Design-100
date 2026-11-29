//go:build !unix

package content

import "os/exec"

func killProcessGroup(cmd *exec.Cmd) {}
