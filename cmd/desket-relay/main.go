// Command desket-relay pairs outbound registration streams with incoming TLS
// sessions. Only the registration channel terminates at this server.
package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"flag"
	"io"
	"log"
	"net"
	"strings"
	"sync"
	"time"
)

const (
	helloLimit       = 64 << 10
	registrationTTL  = 45 * time.Second
	handshakeTimeout = 10 * time.Second
	maxIdle          = 6
)

type relay struct {
	host    string
	tls     *tls.Config
	mu      sync.Mutex
	waiting map[string][]*slot
}
type slot struct {
	request chan net.Conn
}

// Capture the TLS records consumed by the standard ClientHello parser, then
// replay them unchanged to the selected endpoint, including fragmented hellos.
type capturedHello struct {
	net.Conn
	prefix bytes.Buffer
}

func (c *capturedHello) Read(p []byte) (int, error) {
	if c.prefix.Len()+len(p) > helloLimit {
		p = p[:helloLimit-c.prefix.Len()]
	}
	if len(p) == 0 {
		return 0, errors.New("large hello")
	}
	n, err := c.Conn.Read(p)
	c.prefix.Write(p[:n])
	return n, err
}
func (c *capturedHello) Write(p []byte) (int, error) { return len(p), nil }

type replay struct {
	net.Conn
	input io.Reader
}

func (c *replay) Read(p []byte) (int, error) { return c.input.Read(p) }
func readName(conn net.Conn) (string, net.Conn) {
	capture := &capturedHello{Conn: conn}
	var host string
	parser := tls.Server(capture, &tls.Config{GetConfigForClient: func(info *tls.ClientHelloInfo) (*tls.Config, error) {
		host = strings.ToLower(info.ServerName)
		return nil, errors.New("routing complete")
	}})
	_ = parser.Handshake()
	return host, &replay{conn, io.MultiReader(&capture.prefix, conn)}
}
func routeName(cert []byte, host string) string {
	pin := sha256.Sum256(cert)
	return "dk-" + hex.EncodeToString(pin[:16]) + "." + host
}
func (r *relay) remove(host string, target *slot) {
	r.mu.Lock()
	defer r.mu.Unlock()
	queue := r.waiting[host]
	for i, s := range queue {
		if s == target {
			queue = append(queue[:i], queue[i+1:]...)
			break
		}
	}
	if len(queue) == 0 {
		delete(r.waiting, host)
	} else {
		r.waiting[host] = queue
	}
}
func (r *relay) register(stream *tls.Conn) {
	if stream.Handshake() != nil {
		return
	}
	certs := stream.ConnectionState().PeerCertificates
	if len(certs) == 0 {
		return
	}
	host := routeName(certs[0].Raw, r.host)
	ip, _, err := net.SplitHostPort(stream.RemoteAddr().String())
	if err != nil || len(ip) > 45 {
		return
	}
	s := &slot{request: make(chan net.Conn, 1)}
	r.mu.Lock()
	if len(r.waiting[host]) >= maxIdle {
		r.mu.Unlock()
		return
	}
	r.waiting[host] = append(r.waiting[host], s)
	r.mu.Unlock()
	defer func() {
		r.remove(host, s)
		select {
		case abandoned := <-s.request:
			abandoned.Close()
		default:
		}
	}()
	if _, err = stream.Write(append([]byte{byte(len(ip))}, ip...)); err != nil {
		return
	}
	stream.SetDeadline(time.Time{})
	// An idle client sends no application bytes until signalled. Detect a
	// disconnected registration immediately and unblock the read on handoff.
	stream.SetReadDeadline(time.Now().Add(registrationTTL))
	idle := make(chan error, 1)
	go func() {
		var data [1]byte
		_, err := stream.Read(data[:])
		idle <- err
	}()
	select {
	case peer := <-s.request:
		stream.SetReadDeadline(time.Now())
		var timeout net.Error
		if !errors.As(<-idle, &timeout) || !timeout.Timeout() {
			peer.Close()
			return
		}
		stream.SetReadDeadline(time.Time{})
		if _, err := stream.Write([]byte{1}); err != nil {
			peer.Close()
			return
		}
		peer.SetDeadline(time.Time{})
		bridge(stream, peer)
	case <-idle:
	}
}
func bridge(a, b net.Conn) {
	defer b.Close()
	done := make(chan struct{})
	go func() { io.Copy(a, b); a.Close(); close(done) }()
	io.Copy(b, a)
	b.Close()
	<-done
}
func (r *relay) handle(conn net.Conn) {
	conn.SetDeadline(time.Now().Add(handshakeTimeout))
	host, stream := readName(conn)
	if host == r.host {
		defer conn.Close()
		r.register(tls.Server(stream, r.tls))
		return
	}
	r.mu.Lock()
	queue := r.waiting[host]
	if len(queue) > 0 {
		r.waiting[host] = queue[1:]
		queue[0].request <- stream
		r.mu.Unlock()
		return
	}
	r.mu.Unlock()
	conn.Close()
}
func main() {
	listen := flag.String("listen", ":443", "TCP listen address")
	host := flag.String("host", "", "relay host with wildcard DNS")
	certFile := flag.String("cert", "", "PEM certificate chain")
	keyFile := flag.String("key", "", "PEM key")
	flag.Parse()
	if *host == "" {
		log.Fatal("missing relay host")
	}
	cert, err := tls.LoadX509KeyPair(*certFile, *keyFile)
	if err != nil {
		log.Fatal("unable to load TLS identity")
	}
	r := relay{host: strings.ToLower(*host), waiting: make(map[string][]*slot), tls: &tls.Config{
		MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{cert}, ClientAuth: tls.RequireAnyClientCert,
	}}
	listener, err := net.Listen("tcp", *listen)
	if err != nil {
		log.Fatal("listen failed")
	}
	defer listener.Close()
	slots := make(chan struct{}, 1024)
	for {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		select {
		case slots <- struct{}{}:
			go func() { defer func() { <-slots }(); r.handle(conn) }()
		default:
			conn.Close()
		}
	}
}
