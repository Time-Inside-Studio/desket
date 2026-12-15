package desktop

import (
	"errors"
	"os"
	"runtime"
	"slices"
	"sort"

	"desket-go/internal/pet"
	"github.com/egoist/mygo"
)

type memoryProcess struct {
	PID          int     `json:"pid"`
	ParentPID    int     `json:"parentPid"`
	Name         string  `json:"name"`
	WorkingBytes *uint64 `json:"workingBytes"`
	PrivateBytes *uint64 `json:"privateBytes,omitempty"`
	Kind         string  `json:"kind,omitempty"`
}

type memoryWindow struct {
	ID         int              `json:"id"`
	Visible    bool             `json:"visible"`
	BrowserPID int              `json:"browserPid,omitempty"`
	Kind       string           `json:"kind"`
	Pet        *pet.ImageMemory `json:"pet,omitempty"`
	Wardrobe   *wardrobeMemory  `json:"wardrobe,omitempty"`
}

type memoryAllocation struct {
	Bytes int64    `json:"bytes"`
	Stack []string `json:"stack"`
}

func (h *Host) MemoryDiagnostics(detail bool) (any, error) {
	if !h.frontendDev {
		return nil, errors.New("memory diagnostics require development mode")
	}
	h.mu.RLock()
	windows := make(map[int]*mygo.Window, len(h.windows))
	for id, window := range h.windows {
		windows[id] = window
	}
	pets := make(map[int]*pet.Window, len(h.native))
	for id, window := range h.native {
		pets[id] = window
	}
	toolbars := make(map[int]*Toolbar, len(h.toolbars))
	for id, window := range h.toolbars {
		toolbars[id] = window
	}
	wardrobes := make(map[int]*Wardrobe, len(h.wardrobes))
	for id, window := range h.wardrobes {
		wardrobes[id] = window
	}
	h.mu.RUnlock()

	rows := make([]memoryWindow, 0, len(windows))
	kinds := map[int]string{os.Getpid(): "go"}
	mygo.RunOnMain(func() {
		for id, window := range windows {
			if window.IsDestroyed() {
				continue
			}
			row := memoryWindow{ID: id, Visible: window.IsVisible(), Kind: "native-window"}
			if toolbars[id] != nil {
				row.Kind = "native-toolbar"
			} else if wardrobe := wardrobes[id]; wardrobe != nil {
				row.Kind = "native-wardrobe"
				stats := wardrobe.Memory()
				row.Wardrobe = &stats
			} else if native := pets[id]; native != nil {
				row.Kind = "native-pet"
				stats := native.ImageMemory()
				row.Pet = &stats
			} else if pid := window.Page().ProcessID(); pid > 0 {
				row.Kind = "webview"
				row.BrowserPID = pid
				if _, seen := kinds[pid]; !seen {
					kinds[pid] = "webview"
					if runtime.GOOS == "darwin" {
						kinds[pid] = "webview-content"
					}
					if gpu := window.Page().GPUProcessID(); gpu > 0 && gpu != pid {
						kinds[gpu] = "gpu"
					}
				}
			}
			rows = append(rows, row)
		}
	})
	slices.SortFunc(rows, func(a, b memoryWindow) int { return a.ID - b.ID })

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	var allocations []memoryAllocation
	if detail {
		allocations = retainedAllocations()
	}
	processes, processErr := processTable()
	return map[string]any{
		"go":          map[string]any{"pid": os.Getpid(), "heapBytes": mem.HeapAlloc, "heapReservedBytes": mem.HeapSys, "heapReleasedBytes": mem.HeapReleased, "runtimeBytes": mem.Sys, "goroutines": runtime.NumGoroutine()},
		"windows":     rows,
		"processes":   memoryTree(processes, kinds),
		"processInfo": processErr == nil,
		"allocations": allocations,
	}, nil
}

func memoryTree(processes []memoryProcess, roots map[int]string) []memoryProcess {
	children := make(map[int][]memoryProcess)
	byPID := make(map[int]memoryProcess)
	for _, process := range processes {
		children[process.ParentPID] = append(children[process.ParentPID], process)
		byPID[process.PID] = process
	}
	seen := make(map[int]bool)
	rows := make([]memoryProcess, 0, len(roots))
	var visit func(int)
	visit = func(pid int) {
		process, exists := byPID[pid]
		if !exists || seen[pid] {
			return
		}
		seen[pid] = true
		process.Kind = roots[pid]
		measureProcess(&process)
		rows = append(rows, process)
		for _, child := range children[pid] {
			visit(child.PID)
		}
	}
	for pid := range roots {
		visit(pid)
	}
	slices.SortFunc(rows, func(a, b memoryProcess) int { return a.PID - b.PID })
	return rows
}

func retainedAllocations() []memoryAllocation {
	n, _ := runtime.MemProfile(nil, false)
	var records []runtime.MemProfileRecord
	for {
		records = make([]runtime.MemProfileRecord, n+32)
		var ok bool
		n, ok = runtime.MemProfile(records, false)
		if ok {
			records = records[:n]
			break
		}
	}
	sort.Slice(records, func(i, j int) bool { return records[i].InUseBytes() > records[j].InUseBytes() })
	result := make([]memoryAllocation, 0, 12)
	for _, record := range records {
		if len(result) == 12 || record.InUseBytes() <= 0 {
			break
		}
		stack := make([]string, 0, 6)
		frames := runtime.CallersFrames(record.Stack())
		for len(stack) < 6 {
			frame, more := frames.Next()
			if frame.Function != "" {
				stack = append(stack, frame.Function)
			}
			if !more {
				break
			}
		}
		result = append(result, memoryAllocation{Bytes: record.InUseBytes(), Stack: stack})
	}
	return result
}
