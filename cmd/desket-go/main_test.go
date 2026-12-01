package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPortableRootIsLocatedBesideExecutable(t *testing.T) {
	delivery := t.TempDir()
	executable := filepath.Join(delivery, "desket-go")
	source := t.TempDir()
	t.Chdir(source)

	root, packaged, err := applicationRoot("", executable)
	if err != nil || packaged || root != source {
		t.Fatalf("source root = %q, packaged = %t, err = %v", root, packaged, err)
	}
	if err := os.WriteFile(filepath.Join(delivery, "desket-portable.json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	root, packaged, err = applicationRoot("", executable)
	if err != nil || !packaged || root != delivery {
		t.Fatalf("portable root = %q, packaged = %t, err = %v", root, packaged, err)
	}
	root, packaged, err = applicationRoot(source, executable)
	if err != nil || packaged || root != source {
		t.Fatalf("explicit root = %q, packaged = %t, err = %v", root, packaged, err)
	}
}
