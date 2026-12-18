package desktop

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestTextContextMenu(t *testing.T) {
	for _, editable := range []bool{false, true} {
		copyItem := &mygo.MenuItem{ID: mygo.ContextMenuCopy}
		paste := &mygo.MenuItem{ID: mygo.ContextMenuPaste}
		inspect := &mygo.MenuItem{ID: mygo.ContextMenuInspect}
		event := &mygo.ContextMenuEvent{Editable: editable, SelectionText: "message", Menu: mygo.NewMenu([]*mygo.MenuItem{copyItem, paste, inspect})}
		textContextMenu(event)
		if event.DefaultPrevented() || copyItem.Hidden || paste.Hidden == editable || !inspect.Hidden {
			t.Fatalf("unexpected context menu for editable=%t", editable)
		}
	}
	event := &mygo.ContextMenuEvent{Menu: mygo.NewMenu(nil)}
	textContextMenu(event)
	if !event.DefaultPrevented() {
		t.Fatal("background menu should be suppressed")
	}
}

func TestWindowsAssetSourcesRespectsContentSecurityPolicy(t *testing.T) {
	html := `<meta http-equiv="Content-Security-Policy" content="script-src 'self'; img-src 'self' desket-asset: data:; media-src petstory:; connect-src desket-asset:">`
	got := windowsAssetSources(html)
	for _, directive := range []string{
		"script-src 'self';",
		"img-src 'self' desket-asset: http://*.desket-asset.localhost data:;",
		"media-src petstory: http://*.petstory.localhost;",
		"connect-src desket-asset: http://*.desket-asset.localhost",
	} {
		if !strings.Contains(got, directive) {
			t.Errorf("missing %q in %s", directive, got)
		}
	}
}

func TestServeAssetPreservesTheWebViewCORSOrigin(t *testing.T) {
	host := &Host{resource: func(*http.Request) (*http.Response, error) {
		return &http.Response{Header: http.Header{
			"Access-Control-Allow-Origin": {"*"},
			"Content-Type":                {"image/png"},
		}}, nil
	}}
	origin := "http://app.desket.localhost"
	response := httptest.NewRecorder()
	response.Header().Set("Access-Control-Allow-Origin", origin)
	host.serveAsset(response, httptest.NewRequest(http.MethodGet, "/body.png", nil))
	values := response.Result().Header.Values("Access-Control-Allow-Origin")
	if len(values) != 1 || values[0] != origin {
		t.Fatalf("expected a single allowed origin, got %q", values)
	}
}

func TestServeFrontendLimitsDevelopmentPagesToDevelopmentMode(t *testing.T) {
	root := t.TempDir()
	regular := "dist/renderer/main.html"
	development := "output/renderer-dev/dev-windows-test/main.html"
	profile := "output/platform-dev-data/state.json"
	for _, file := range []string{regular, development, profile} {
		fullPath := filepath.Join(root, filepath.FromSlash(file))
		if err := os.MkdirAll(filepath.Dir(fullPath), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(fullPath, []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, test := range []struct {
		path string
		dev  bool
		want int
	}{
		{regular, false, http.StatusOK},
		{development, true, http.StatusOK},
		{development, false, http.StatusNotFound},
		{profile, true, http.StatusNotFound},
		{"output/renderer-dev/dev-windows-test/../../platform-dev-data/state.json", true, http.StatusNotFound},
	} {
		host := &Host{root: root, frontendDev: test.dev}
		response := httptest.NewRecorder()
		host.serveFrontend(response, httptest.NewRequest(http.MethodGet, "/"+test.path, nil))
		if response.Code != test.want {
			t.Errorf("%s (dev=%v): status %d, want %d", test.path, test.dev, response.Code, test.want)
		}
	}
}

func TestServeFrontendExposesOnlyThePlatformIconOutsideUIAssets(t *testing.T) {
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "assets", "private.png"), []byte("private artwork"), 0600); err != nil {
		t.Fatal(err)
	}
	host := &Host{root: root, brandIcon: []byte("platform icon")}
	icon := httptest.NewRecorder()
	host.serveFrontend(icon, httptest.NewRequest(http.MethodGet, "/assets/icon.png", nil))
	if icon.Code != http.StatusOK || icon.Header().Get("Content-Type") != "image/png" || icon.Body.String() != "platform icon" {
		t.Fatalf("unexpected icon response: %d %v %q", icon.Code, icon.Header(), icon.Body)
	}
	private := httptest.NewRecorder()
	host.serveFrontend(private, httptest.NewRequest(http.MethodGet, "/assets/private.png", nil))
	if private.Code != http.StatusNotFound {
		t.Fatalf("unexpected status for another asset: %d", private.Code)
	}
}

func TestValidVibrancyAcceptsSupportedMaterialsAndRejectsUnknown(t *testing.T) {
	for _, value := range []string{"", "sidebar", "acrylic", "mica", "tabbed", "under-window", "glass"} {
		got, err := validVibrancy(value)
		if err != nil || string(got) != value {
			t.Fatalf("validVibrancy(%q) = (%q, %v), want (%q, nil)", value, got, err, value)
		}
	}
	if _, err := validVibrancy("invalid-material"); err == nil {
		t.Fatal("expected unsupported vibrancy error")
	}
}
