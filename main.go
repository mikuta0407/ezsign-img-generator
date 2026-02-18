package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
)

//go:embed dist
var embeddedDist embed.FS

func main() {
	port := flag.Int("port", 8080, "port to listen on")
	flag.Parse()

	distFS, err := fs.Sub(embeddedDist, "dist")
	if err != nil {
		log.Fatalf("failed to load embedded dist: %v", err)
	}

	fileServer := http.FileServer(http.FS(distFS))

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if path == "/" {
			http.ServeFileFS(w, r, distFS, "index.html")
			return
		}

		if _, statErr := fs.Stat(distFS, path[1:]); statErr == nil {
			fileServer.ServeHTTP(w, r)
			return
		}

		http.ServeFileFS(w, r, distFS, "index.html")
	})

	addr := fmt.Sprintf(":%d", *port)
	log.Printf("serving embedded dist on http://localhost%s", addr)
	if err := http.ListenAndServe(addr, handler); err != nil {
		log.Fatalf("server stopped: %v", err)
	}
}
