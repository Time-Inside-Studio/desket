package main

import (
	"encoding/json"
	"testing"
)

func TestExecutableIdentity(test *testing.T) {
	meta := metadata{ProductName: "Desket", Version: "1.2.3-dev-abc1234"}
	meta.Author.Name = "Time Inside Studio"
	for _, expected := range []struct{ name, description string }{
		{"desket", "Desket"},
		{"runtime", "Desket Runtime"},
		{"DesketSetup", "Desket Installer"},
		{"uninstall", "Desket Uninstaller"},
	} {
		filename := expected.name + ".exe"
		info, err := meta.fileInfo(filename)
		if err != nil {
			test.Fatal(err)
		}
		if info.FileVersion != [4]uint16{1, 2, 3, 0} || info.ProductVersion != info.FileVersion || !info.Flags.Prerelease {
			test.Fatalf("unexpected fixed version for %s", filename)
		}
		data, err := json.Marshal(&info)
		if err != nil {
			test.Fatal(err)
		}
		var resource struct{ Info map[string]map[string]string }
		if err := json.Unmarshal(data, &resource); err != nil {
			test.Fatal(err)
		}
		fields := resource.Info["0409"]
		if fields["FileDescription"] != expected.description || fields["InternalName"] != expected.name ||
			fields["OriginalFilename"] != filename || fields["CompanyName"] != meta.Author.Name ||
			fields["ProductName"] != meta.ProductName || fields["ProductVersion"] != meta.Version || fields["FileVersion"] != "1.2.3.0" {
			test.Errorf("unexpected file properties for %s: %v", filename, fields)
		}
	}
}

func TestVersionBounds(test *testing.T) {
	meta := metadata{ProductName: "Desket", Version: "65535.0.1"}
	meta.Author.Name = "Time Inside Studio"
	info, err := meta.fileInfo("runtime.exe")
	if err != nil || info.Flags.Prerelease || info.FileVersion != [4]uint16{65535, 0, 1, 0} {
		test.Fatalf("unexpected release version %v: %v", info.FileVersion, err)
	}
	for _, invalid := range []string{"", "1.2", "1.2.3-", "1.2.3.4", "1.65536.3", "1.2.3\x00"} {
		meta.Version = invalid
		if _, err := meta.fileInfo("runtime.exe"); err == nil {
			test.Errorf("accepted invalid version %q", invalid)
		}
	}
}
