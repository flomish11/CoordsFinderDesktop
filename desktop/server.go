package main

import (
	"embed"
	"io/fs"
	"net"
	"net/http"
	"path"
	"strings"
	"time"
)

//go:embed all:web
var web embed.FS

func serve() (string, func(), error) {
	// A stable local origin keeps IndexedDB projects available after restart.
	l, err := net.Listen("tcp4", "127.0.0.1:49173")
	if err != nil {
		return "", nil, err
	}
	base, _ := fs.Sub(web, "web")
	files := http.FileServer(http.FS(base))
	types := map[string]string{".json": "application/json", ".wasm": "application/wasm", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".html": "text/html; charset=utf-8", ".wcf": "application/octet-stream", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp"}
	host := l.Addr().String()
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/native/") {
			nativeAPI(w, r)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			http.NotFound(w, r)
			return
		}
		p := r.URL.Path
		switch p {
		case "/info/what-is-this", "/info/how-to-use", "/info/faq":
			r.URL.Path = "/"
			p = "/"
		}
		if p == "/" {
			p = "/index.html"
		}
		if t, ok := types[path.Ext(p)]; ok {
			w.Header().Set("Content-Type", t)
		} else {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
	s := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	go s.Serve(l)
	return "http://" + host + "/", func() { s.Close(); closeNative() }, nil
}
