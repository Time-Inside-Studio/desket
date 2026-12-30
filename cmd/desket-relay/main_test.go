package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"io"
	"math/big"
	"net"
	"testing"
	"time"
)

func testIdentity(t *testing.T, name string) tls.Certificate {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{name}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
}
func TestRelayForwardsPinnedTLS(t *testing.T) {
	host := "relay.example.org"
	server := testIdentity(t, host)
	device := testIdentity(t, "*."+host)
	r := relay{host: host, waiting: make(map[string][]*slot), tls: &tls.Config{Certificates: []tls.Certificate{server}, ClientAuth: tls.RequireAnyClientCert}}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go r.handle(conn)
		}
	}()
	dial := func(name string, trusted tls.Certificate, client ...tls.Certificate) *tls.Conn {
		roots := x509.NewCertPool()
		leaf, err := x509.ParseCertificate(trusted.Certificate[0])
		if err != nil {
			t.Fatal(err)
		}
		roots.AddCert(leaf)
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 3 * time.Second}, "tcp", listener.Addr().String(), &tls.Config{ServerName: name, RootCAs: roots, Certificates: client})
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		return conn
	}
	tunnel := dial(host, server, device)
	defer tunnel.Close()
	header := make([]byte, 10)
	if _, err := io.ReadFull(tunnel, header); err != nil || string(header[1:]) != "127.0.0.1" {
		t.Fatal("observed address missing", err)
	}
	go func() {
		var signal [1]byte
		if _, err := io.ReadFull(tunnel, signal[:]); err != nil || signal[0] != 1 {
			return
		}
		service := tls.Server(tunnel, &tls.Config{Certificates: []tls.Certificate{device}})
		defer service.Close()
		io.Copy(service, service)
	}()
	link := dial(routeName(device.Certificate[0], host), device)
	defer link.Close()
	if _, err := link.Write([]byte("hello")); err != nil {
		t.Fatal(err)
	}
	reply := make([]byte, 5)
	if _, err := io.ReadFull(link, reply); err != nil || string(reply) != "hello" {
		t.Fatal(err)
	}
}
