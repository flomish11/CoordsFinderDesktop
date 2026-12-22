package main

import (
	wv "github.com/jchv/go-webview2"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

var user32 = syscall.NewLazyDLL("user32.dll")

func warn(msg string) {
	text, _ := syscall.UTF16PtrFromString(msg)
	title, _ := syscall.UTF16PtrFromString("WebCoordsFinder Desktop")
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), 48)
}
func main() {
	runtime.LockOSThread()
	url, closeApp, err := serve()
	if err != nil {
		warn("Close any other copy of WebCoordsFinder Desktop and try again. The local port 49173 is in use or unavailable.")
		return
	}
	defer closeApp()
	dir, err := os.UserCacheDir()
	if err != nil {
		warn("The local profile folder is unavailable.")
		return
	}
	w := wv.NewWithOptions(wv.WebViewOptions{AutoFocus: true, DataPath: filepath.Join(dir, "WebCoordsFinderDesktop", "Profile"), WindowOptions: wv.WindowOptions{Title: "WebCoordsFinder Desktop", Width: 1210, Height: 780, Center: true}})
	if w == nil {
		warn("Install the Microsoft Edge WebView2 Evergreen Runtime, then reopen the app.")
		return
	}
	defer w.Destroy()
	user32.NewProc("ShowWindow").Call(uintptr(w.Window()), 3)
	w.Navigate(url)
	// WebView2 hosts do not always propagate minimisation to the DOM.
	hwnd := uintptr(w.Window())
	done := make(chan struct{})
	defer close(done)
	go func() {
		isIconic := user32.NewProc("IsIconic")
		tick := time.NewTicker(250 * time.Millisecond)
		defer tick.Stop()
		hidden := false
		for {
			select {
			case <-done:
				return
			case <-tick.C:
				v, _, _ := isIconic.Call(hwnd)
				if (v != 0) != hidden {
					hidden = v != 0
					js := "window.dispatchEvent(new Event('desktop-restore'))"
					if hidden {
						js = "window.dispatchEvent(new Event('desktop-minimize'))"
					}
					w.Dispatch(func() { w.Eval(js) })
				}
			}
		}
	}()
	w.Run()
}
