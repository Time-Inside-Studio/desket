package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"desket-go/internal/desktop"
)

func TestMediaDescriptorRequiresOriginalBytes(t *testing.T) {
	file := filepath.Join(t.TempDir(), "portrait.png")
	data := []byte("image")
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(data))
	media := desktop.MediaFile{File: file, Size: 5, SHA256: digest}
	opened, err := media.Open()
	if err != nil {
		t.Fatal(err)
	}
	opened.Close()
	if err := os.WriteFile(file, []byte("other"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := media.Open(); err == nil {
		t.Fatal("accepted modified file")
	}
}

func TestManagementCreationIdentifiesOnlyPlatformPreloads(t *testing.T) {
	for _, sample := range []struct {
		payload string
		want    int
	}{
		{`{"id":4,"options":{"webPreferences":{"preload":"C:\\Desket\\dist\\host\\platform-preload.cjs"}}}`, 4},
		{`{"id":5,"options":{"webPreferences":{"preload":"/app/dist/host/platform-preload.cjs"}}}`, 5},
		{`{"id":6,"options":{"webPreferences":{"preload":"/app/dist/host/pet-preload.cjs"}}}`, 0},
		{`{"id":0,"options":{"webPreferences":{"preload":"platform-preload.cjs"}}}`, 0},
		{`{invalid`, 0},
	} {
		if got := managementCreation(json.RawMessage(sample.payload)); got != sample.want {
			t.Fatalf("managementCreation(%s) = %d, want %d", sample.payload, got, sample.want)
		}
	}
}

func TestProfileRootRequiresV5MarkerInExistingData(t *testing.T) {
	root := t.TempDir()
	if err := checkProfileRoot(root); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "platform-profiles.json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkProfileRoot(root); err == nil {
		t.Fatal("accepted an unversioned profile")
	}
	marker := filepath.Join(root, "desket-profile-version")
	if err := os.WriteFile(marker, []byte("3\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkProfileRoot(root); err == nil {
		t.Fatal("accepted a v3 profile")
	}
	if err := os.WriteFile(marker, []byte("4\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkProfileRoot(root); err == nil {
		t.Fatal("accepted a v4 profile")
	}
	if err := checkProfileRoot(filepath.Join(root, "nested")); err == nil {
		t.Fatal("accepted a directory inside a v4 profile")
	}
	if _, err := os.Stat(filepath.Join(root, "nested")); !os.IsNotExist(err) {
		t.Fatal("modified the old profile")
	}
	if err := os.WriteFile(marker, []byte("5\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkProfileRoot(root); err != nil {
		t.Fatal(err)
	}
	if err := checkProfileRoot(filepath.Join(root, "nested")); err == nil {
		t.Fatal("accepted a directory inside a v5 profile")
	}
}

func TestAppBundleUsesSealedResources(t *testing.T) {
	contents := filepath.Join(t.TempDir(), "Desket.app", "Contents")
	resources := filepath.Join(contents, "Resources")
	if err := os.MkdirAll(resources, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(resources, "desket-portable.json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	executable := filepath.Join(contents, "MacOS", "desket")
	root, packaged, err := applicationRoot("", executable)
	if err != nil || !packaged || root != resources {
		t.Fatalf("bundle root = %q, packaged = %t, err = %v", root, packaged, err)
	}
}

func TestPortableRootIsLocatedBesideExecutable(t *testing.T) {
	delivery := t.TempDir()
	executable := filepath.Join(delivery, "desket")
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
