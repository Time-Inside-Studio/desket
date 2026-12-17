package sidecar

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync"
	"time"
)

type Handler func(method string, params json.RawMessage) (any, error)

type message struct {
	ID     uint64          `json:"id,omitempty"`
	Method string          `json:"method,omitempty"`
	Params json.RawMessage `json:"params,omitempty"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

type Client struct {
	command *exec.Cmd
	input   io.WriteCloser
	output  *json.Encoder
	receive Handler
	onPanic func(string)

	writeMu sync.Mutex
	stateMu sync.Mutex
	nextID  uint64
	pending map[uint64]chan message
	done    chan struct{}
	err     error
}

func Start(root, program string, args []string, receive Handler, panicHandlers ...func(string)) (*Client, error) {
	cmd := exec.Command(program, args...)
	configureChildProcess(cmd)
	cmd.Dir = root
	cmd.Stderr = os.Stderr
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		_ = input.Close()
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		_ = input.Close()
		_ = output.Close()
		return nil, err
	}
	client := &Client{
		command: cmd,
		input:   input,
		output:  json.NewEncoder(input),
		receive: receive,
		pending: make(map[uint64]chan message),
		done:    make(chan struct{}),
	}
	if len(panicHandlers) != 0 {
		client.onPanic = panicHandlers[0]
	}
	client.goRun("rpc-read", func() { client.read(output) })
	return client, nil
}

func (c *Client) goRun(stage string, run func()) {
	go func() {
		defer func() {
			if recovered := recover(); recovered != nil {
				if c.onPanic != nil {
					c.onPanic(stage)
				}
				panic(recovered)
			}
		}()
		run()
	}()
}

func (c *Client) Done() <-chan struct{} { return c.done }

func (c *Client) Err() error {
	c.stateMu.Lock()
	defer c.stateMu.Unlock()
	return c.err
}

func (c *Client) send(packet message) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.output.Encode(packet)
}

func (c *Client) Notify(method string, params any) error {
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	return c.send(message{Method: method, Params: raw})
}

func (c *Client) Call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	reply := make(chan message, 1)
	c.stateMu.Lock()
	c.nextID++
	id := c.nextID
	c.pending[id] = reply
	c.stateMu.Unlock()
	defer func() {
		c.stateMu.Lock()
		delete(c.pending, id)
		c.stateMu.Unlock()
	}()
	if err := c.send(message{ID: id, Method: method, Params: raw}); err != nil {
		return nil, err
	}
	select {
	case packet := <-reply:
		if packet.Error != "" {
			return nil, errors.New(packet.Error)
		}
		return packet.Result, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-c.done:
		return nil, errors.New("Desket runtime exited")
	}
}

func (c *Client) read(output io.Reader) {
	decoder := json.NewDecoder(bufio.NewReader(output))
	incoming := make(chan message, 128)
	c.goRun("rpc-dispatch", func() {
		for item := range incoming {
			if item.ID == 0 {
				if _, err := c.receive(item.Method, item.Params); err != nil {
					fmt.Fprintf(os.Stderr, "Desket %s: %v\n", item.Method, err)
				}
				continue
			}
			c.goRun("rpc-response", func() { c.respond(item) })
		}
	})
	var readErr error
	for {
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			readErr = err
			break
		}
		packet, err := decodePacket(raw)
		if err != nil {
			readErr = err
			break
		}
		if packet.Method != "" {
			incoming <- packet
			continue
		}
		c.stateMu.Lock()
		if pending := c.pending[packet.ID]; pending != nil {
			select {
			case pending <- packet:
			default:
			}
		}
		c.stateMu.Unlock()
	}
	close(incoming)
	if readErr != io.EOF {
		_ = c.command.Process.Kill()
	}
	waitErr := c.command.Wait()
	_ = c.input.Close()
	c.stateMu.Lock()
	if readErr != io.EOF {
		c.err = fmt.Errorf("Desket runtime RPC: %w", readErr)
	} else {
		c.err = waitErr
	}
	close(c.done)
	c.stateMu.Unlock()
}

func (c *Client) respond(packet message) {
	defer func() {
		if recovered := recover(); recovered != nil {
			if c.onPanic != nil {
				c.onPanic("rpc-response-recovered")
			}
			_ = c.send(message{ID: packet.ID, Error: "native host request failed"})
		}
	}()
	result, err := c.receive(packet.Method, packet.Params)
	reply := message{ID: packet.ID}
	if err == nil {
		reply.Result, err = json.Marshal(result)
	}
	if err != nil {
		reply.Error = err.Error()
	}
	_ = c.send(reply)
}

func (c *Client) Close() error {
	select {
	case <-c.done:
		return c.Err()
	default:
	}
	_ = c.Notify("app.shutdown", nil)
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	select {
	case <-c.done:
		return c.Err()
	case <-timer.C:
		_ = c.command.Process.Kill()
		<-c.done
		return c.Err()
	}
}
