package main

import (
	"bufio"

	"encoding/json"
	"fmt"
	"io"

	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

type State struct {
	Project, Config, Device, Progress string
	Running                           bool
	Log                               string
	Results                           []string
	Count                             int
	Status                            string
}
type Request struct {
	Config, Backend, Project string
	Threads                  int
}

var mu sync.Mutex
var state = State{Status: "Ready"}
var active *exec.Cmd

var quitting bool
var workers sync.WaitGroup
var dir string

func stop() {
	if active != nil && active.Process != nil {
		state.Status = "Stopping"
		active.Process.Kill()
	}
}
func run(q Request) error {
	if dir == "" {
		d, e := os.MkdirTemp("", "WebCoordsFinder-")
		if e != nil {
			return e
		}
		if e = os.WriteFile(filepath.Join(d, "coordsfinder.exe"), engine, 0700); e != nil {
			os.RemoveAll(d)
			return e
		}
		dir = d
	}
	if state.Running {
		return fmt.Errorf("Stop the current scan first")
	}
	if q.Threads < 0 || q.Threads > 1024 || (q.Backend != "auto" && q.Backend != "cpu" && q.Backend != "gpu") {
		return fmt.Errorf("Check backend and thread count")
	}
	file := filepath.Join(dir, "scan.conf")
	if err := os.WriteFile(file, []byte(q.Config), 0600); err != nil {
		return err
	}
	args := []string{"-b", q.Backend}
	if q.Threads > 0 {
		args = append(args, "-t", strconv.Itoa(q.Threads))
	}
	args = append(args, file)
	cmd := exec.Command(filepath.Join(dir, "coordsfinder.exe"), args...)
	cmd.Dir = dir
	hide(cmd)
	pipe, writer := io.Pipe()
	cmd.Stdout = writer
	cmd.Stderr = writer
	if err := cmd.Start(); err != nil {
		pipe.Close()
		writer.Close()
		return err
	}
	workers.Add(1)
	active = cmd
	state = State{Running: true, Status: "Scanning", Project: q.Project, Config: q.Config}
	go func() {
		defer workers.Done()
		done := make(chan error, 1)
		go func() { e := cmd.Wait(); writer.Close(); done <- e }()
		sc := bufio.NewScanner(pipe)
		sc.Split(func(data []byte, end bool) (int, []byte, error) {
			for i, b := range data {
				if b == '\r' || b == '\n' {
					return i + 1, data[:i], nil
				}
			}
			if len(data) > 8192 || end && len(data) > 0 {
				return len(data), data, nil
			}
			return 0, nil, nil
		})
		summary := false
		for sc.Scan() {
			s := strings.TrimSpace(sc.Text())
			if s == "" {
				continue
			}
			mu.Lock()
			if strings.Contains(s, "==========") {
				summary = true
			}
			if strings.HasPrefix(s, "Backend:") {
				state.Device = strings.TrimPrefix(s, "Backend: ")
			}
			if strings.HasPrefix(s, "Progress:") {
				state.Progress = strings.TrimPrefix(s, "Progress: ")
			}
			if strings.HasPrefix(s, "Warning: no --output file") {
				s = "Results are kept in this window. Export before the next scan."
			}
			if strings.HasPrefix(s, "Found ") {
				if !summary {
					state.Count++
					if len(state.Results) < 1000 {
						state.Results = append(state.Results, s)
					}
				}
			} else {
				state.Log += strings.ReplaceAll(s, dir+string(os.PathSeparator), "") + "\n"
				if len(state.Log) > 12000 {
					state.Log = state.Log[len(state.Log)-10000:]
				}
			}
			mu.Unlock()
		}
		e := <-done
		mu.Lock()
		defer mu.Unlock()
		if state.Status == "Stopping" {
			state.Status = "Stopped"
		} else {
			state.Status = "Complete"
			if e != nil {
				state.Status = "Failed"
				state.Log += e.Error()
			}
		}
		state.Running = false
		active = nil
	}()
	return nil
}
func closeNative() {
	mu.Lock()
	quitting = true
	stop()
	mu.Unlock()
	workers.Wait()
	if dir != "" {
		os.RemoveAll(dir)
	}
}
func nativeAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+r.Host || r.Header.Get("X-WCF-Desktop") != "1" {
		http.Error(w, "Local requests only", 403)
		return
	}
	var q Request
	if r.URL.Path == "/native/run" {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(&q) != nil || len(q.Project) > 512 || len(q.Config) > 1<<20 {
			http.Error(w, "Invalid search settings", 400)
			return
		}
		if strings.Contains(q.Config, "[offsets]") {
			q.Backend = "cpu"
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if quitting {
		http.Error(w, "Closing", 410)
		return
	}
	switch r.URL.Path {
	case "/native/run":
		if err := run(q); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
	case "/native/stop":
		stop()
	case "/native/status":
	default:
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(state)
}
