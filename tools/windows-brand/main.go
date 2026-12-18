package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/tc-hib/winres"
	"github.com/tc-hib/winres/version"
)

type metadata struct {
	ProductName string
	Version     string
	Author      struct{ Name string }
}

var buildVersion = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$`)

func (meta metadata) fileInfo(filename string) (version.Info, error) {
	var info version.Info
	suffix, known := map[string]string{
		"desket.exe":      "",
		"runtime.exe":     " Runtime",
		"DesketSetup.exe": " Installer",
		"uninstall.exe":   " Uninstaller",
	}[filename]
	if !known || meta.ProductName == "" || meta.Author.Name == "" {
		return info, fmt.Errorf("missing Windows branding for %s", filename)
	}
	parts := buildVersion.FindStringSubmatch(meta.Version)
	if parts == nil {
		return info, fmt.Errorf("invalid build version: %s", meta.Version)
	}
	for index, part := range parts[1:4] {
		number, err := strconv.ParseUint(part, 10, 16)
		if err != nil {
			return info, fmt.Errorf("invalid Windows version: %w", err)
		}
		info.FileVersion[index] = uint16(number)
	}
	info.ProductVersion = info.FileVersion
	info.Flags.Prerelease = parts[4] != ""
	fields := map[string]string{
		version.CompanyName:      meta.Author.Name,
		version.ProductName:      meta.ProductName,
		version.ProductVersion:   meta.Version,
		version.FileVersion:      fmt.Sprintf("%d.%d.%d.0", info.FileVersion[0], info.FileVersion[1], info.FileVersion[2]),
		version.FileDescription:  meta.ProductName + suffix,
		version.OriginalFilename: filename,
		version.InternalName:     strings.TrimSuffix(filename, ".exe"),
		version.LegalCopyright:   "Copyright © 2026 " + meta.Author.Name,
	}
	for key, value := range fields {
		if err := info.Set(version.LangDefault, key, value); err != nil {
			return info, err
		}
	}
	return info, nil
}

func writeBranded(output *os.File, path string, icon *winres.Icon, info version.Info) error {
	source, err := os.Open(path)
	if err != nil {
		return err
	}
	defer source.Close()
	original, err := winres.LoadFromEXE(source)
	if err != nil {
		return err
	}
	var resources winres.ResourceSet
	original.Walk(func(kind, id winres.Identifier, lang uint16, data []byte) bool {
		switch kind {
		case winres.RT_ICON, winres.RT_GROUP_ICON, winres.RT_VERSION:
			return true
		}
		err = resources.Set(kind, id, lang, data)
		return err == nil
	})
	if err != nil {
		return err
	}
	if err := resources.SetIcon(winres.ID(1), icon); err != nil {
		return err
	}
	resources.SetVersionInfo(info)
	return resources.WriteToEXE(output, source)
}

func brand(path string, icon *winres.Icon, info version.Info) error {
	output, err := os.CreateTemp(filepath.Dir(path), ".brand-*.exe")
	if err != nil {
		return err
	}
	defer os.Remove(output.Name())
	if err := errors.Join(writeBranded(output, path, icon, info), output.Close()); err != nil {
		return err
	}
	return os.Rename(output.Name(), path)
}

func loadIcon(directory, filename string) (*winres.Icon, error) {
	name := "icon.ico"
	if filename == "runtime.exe" {
		name = "runtime.ico"
	}
	file, err := os.Open(filepath.Join(directory, name))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return winres.LoadICO(file)
}

func main() {
	manifest := flag.String("package", "package.json", "build metadata")
	assets := flag.String("assets", "assets", "directory containing executable icons")
	flag.Parse()
	if flag.NArg() == 0 {
		log.Fatal("provide Windows executables to brand")
	}
	data, err := os.ReadFile(*manifest)
	if err != nil {
		log.Fatal(err)
	}
	var meta metadata
	if err := json.Unmarshal(data, &meta); err != nil {
		log.Fatal(err)
	}
	for _, path := range flag.Args() {
		filename := filepath.Base(path)
		info, err := meta.fileInfo(filename)
		if err != nil {
			log.Fatal(err)
		}
		icon, err := loadIcon(*assets, filename)
		if err != nil {
			log.Fatal(err)
		}
		if err := brand(path, icon, info); err != nil {
			log.Fatalf("branding %s: %v", path, err)
		}
	}
}
