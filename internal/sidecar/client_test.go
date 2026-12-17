package sidecar

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestRespondReportsARequestPanicAndRemainsAvailable(t *testing.T) {
	var output bytes.Buffer
	var stages []string
	client := &Client{
		output: json.NewEncoder(&output),
		receive: func(method string, _ json.RawMessage) (any, error) {
			if method == "window.create" {
				panic("private resource path")
			}
			return "ready", nil
		},
		onPanic: func(stage string) { stages = append(stages, stage) },
	}
	client.respond(message{ID: 1, Method: "window.create"})
	client.respond(message{ID: 2, Method: "window.command"})
	decoder := json.NewDecoder(&output)
	var first, second message
	if err := decoder.Decode(&first); err != nil {
		t.Fatal(err)
	}
	if err := decoder.Decode(&second); err != nil {
		t.Fatal(err)
	}
	if first.ID != 1 || first.Error != "native host request failed" || strings.Contains(first.Error, "private") {
		t.Fatalf("unexpected recovered reply: %+v", first)
	}
	if second.ID != 2 || string(second.Result) != `"ready"` || len(stages) != 1 || stages[0] != "rpc-response-recovered" {
		t.Fatalf("the client did not remain available: %+v, %+v", second, stages)
	}
}

func TestDecodePacketEnforcesRequestAndResponseEnvelopes(t *testing.T) {
	valid := []string{
		`{"method":"window.event","params":{}}`,
		`{"id":1,"method":"window.create","params":null}`,
		`{"id":1,"result":null}`,
		`{"id":2,"error":"unavailable"}`,
	}
	for _, input := range valid {
		if _, err := decodePacket(json.RawMessage(input)); err != nil {
			t.Fatalf("valid packet %s: %v", input, err)
		}
	}
	invalid := []string{
		`null`, `[]`, `{}`, `{"method":""}`, `{"method":null}`,
		`{"method":"window.event","id":0}`, `{"method":"window.event","id":-1}`,
		`{"method":"window.event","id":9007199254740992}`,
		`{"id":1,"method":"window.event","result":true}`,
		`{"id":1}`, `{"id":1,"result":true,"error":"failed"}`,
		`{"id":1,"error":""}`, `{"id":1,"error":null}`, `{"id":1,"result":true,"extra":1}`,
	}
	for _, input := range invalid {
		if packet, err := decodePacket(json.RawMessage(input)); err == nil {
			t.Fatalf("invalid packet %s was accepted: %+v", input, packet)
		}
	}
}
