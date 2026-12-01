package desktop

import (
	"errors"
	"syscall"
	"unsafe"
)

var getProcessMemoryInfo = syscall.NewLazyDLL("psapi.dll").NewProc("GetProcessMemoryInfo")

func processTable() ([]memoryProcess, error) {
	handle, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer syscall.CloseHandle(handle)
	var entry syscall.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	var rows []memoryProcess
	for err = syscall.Process32First(handle, &entry); err == nil; err = syscall.Process32Next(handle, &entry) {
		rows = append(rows, memoryProcess{PID: int(entry.ProcessID), ParentPID: int(entry.ParentProcessID), Name: syscall.UTF16ToString(entry.ExeFile[:])})
	}
	if errors.Is(err, syscall.ERROR_NO_MORE_FILES) {
		err = nil
	}
	return rows, err
}

func measureProcess(row *memoryProcess) {
	const processVMRead = 0x0010
	handle, err := syscall.OpenProcess(syscall.PROCESS_QUERY_INFORMATION|processVMRead, false, uint32(row.PID))
	if err != nil {
		return
	}
	defer syscall.CloseHandle(handle)
	var counters struct {
		Size, PageFaults       uint32
		PeakWorking, Working   uintptr
		PeakPaged, Paged       uintptr
		PeakNonPaged, NonPaged uintptr
		Pagefile, PeakPagefile uintptr
		Private                uintptr
	}
	counters.Size = uint32(unsafe.Sizeof(counters))
	ok, _, _ := getProcessMemoryInfo.Call(uintptr(handle), uintptr(unsafe.Pointer(&counters)), uintptr(counters.Size))
	if ok != 0 {
		working, private := uint64(counters.Working), uint64(counters.Private)
		row.WorkingBytes, row.PrivateBytes = &working, &private
	}
}
