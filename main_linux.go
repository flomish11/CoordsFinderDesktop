package main

import (
	"fmt"
	"os"
	"os/signal"
)

func main() {
	url, closeApp, e := serve()
	if e != nil {
		panic(e)
	}
	defer closeApp()
	fmt.Println(url)
	c := make(chan os.Signal, 1)
	signal.Notify(c, os.Interrupt)
	<-c
}
