//go:build unix

package content

import (
	"os/exec"
	"syscall"
)

// killProcessGroup runs cmd in its own process group and, on timeout, kills the
// whole group so children spawned by a Demo cannot outlive it.
func killProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
}
