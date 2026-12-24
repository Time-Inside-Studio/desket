package desktop

import (
	"reflect"
	"testing"
)

func TestCaptureTopPolicyTemporarilySuppressesAndRestoresRequestedState(t *testing.T) {
	var calls []bool
	policy := captureTopPolicy{}
	policy.add(7, true, func(value bool) { calls = append(calls, value) })
	policy.setActive(true)
	policy.set(7, false)
	if policy.canRaise(7) {
		t.Fatal("capture-active window must not be raised")
	}
	policy.setActive(false)
	want := []bool{true, false, false, false}
	if got := calls; len(got) != len(want) {
		t.Fatalf("calls=%v, want %v", got, want)
	}
	for index, value := range want {
		if calls[index] != value {
			t.Fatalf("calls=%v, want %v", calls, want)
		}
	}
	policy.setActive(false)
	if !policy.canRaise(7) {
		t.Fatal("window can be raised after capture ends")
	}
}

func TestCaptureTopPolicyKeepsUnmanagedWindowsUnchanged(t *testing.T) {
	policy := captureTopPolicy{}
	if !policy.canRaise(99) {
		t.Fatal("unmanaged windows should retain existing raise behavior")
	}
	if policy.set(99, true) {
		t.Fatal("setting an unmanaged window must not claim it")
	}
}

func TestCaptureTopPolicyHandlesCreationAndCloseDuringCapture(t *testing.T) {
	var first, second []bool
	policy := captureTopPolicy{}
	policy.setActive(true)
	policy.add(1, true, func(value bool) { first = append(first, value) })
	policy.add(2, false, func(value bool) { second = append(second, value) })
	policy.set(2, true)
	policy.remove(1)
	policy.setActive(false)
	if !reflect.DeepEqual(first, []bool{false}) || !reflect.DeepEqual(second, []bool{false, false, true}) {
		t.Fatalf("closed window = %v, surviving window = %v", first, second)
	}
}

func TestCaptureAllowlistAndDisplayGeometry(t *testing.T) {
	if !captureExecutableAllowed("SNIPASTE.EXE") || captureExecutableAllowed("other.exe") {
		t.Fatal("unexpected screenshot tool identity")
	}
	display := captureArea{-1920, 0, 0, 1080}
	if !captureCoversDisplay(captureArea{-1921, -1, 1, 1081}, display, 2) {
		t.Fatal("full overlay on a negative-coordinate display was missed")
	}
	if captureCoversDisplay(captureArea{-1910, 0, 0, 1080}, display, 2) ||
		captureCoversDisplay(captureArea{0, 0, 0, 0}, display, 2) {
		t.Fatal("partial or empty windows cannot be capture overlays")
	}
}
