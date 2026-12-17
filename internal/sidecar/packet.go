package sidecar

import (
	"encoding/json"
	"errors"
)

const maxSafeRPCID = uint64(1<<53 - 1)

func decodePacket(raw json.RawMessage) (message, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil || fields == nil {
		return message{}, errors.New("invalid RPC envelope")
	}
	method, request := fields["method"]
	for key := range fields {
		if request && key != "id" && key != "method" && key != "params" ||
			!request && key != "id" && key != "result" && key != "error" {
			return message{}, errors.New("invalid RPC envelope field")
		}
	}
	var packet message
	if err := json.Unmarshal(raw, &packet); err != nil {
		return message{}, errors.New("invalid RPC envelope value")
	}
	if _, present := fields["id"]; present && (packet.ID == 0 || packet.ID > maxSafeRPCID) {
		return message{}, errors.New("invalid RPC identifier")
	}
	if request {
		if string(method) == "null" || packet.Method == "" || len(packet.Method) > 128 {
			return message{}, errors.New("invalid RPC method")
		}
		return packet, nil
	}
	_, result := fields["result"]
	_, failure := fields["error"]
	if packet.ID == 0 || result == failure || failure && packet.Error == "" {
		return message{}, errors.New("invalid RPC response")
	}
	return packet, nil
}
