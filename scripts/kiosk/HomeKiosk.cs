using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class DesktopHost
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, int access, IntPtr security);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public int size;
        public string reserved, desktop, title;
        public int x, y, width, height, columns, rows, fill, flags;
        public short show, reservedSize;
        public IntPtr reservedBytes, input, output, error;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process, thread; public int id, threadId; }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string file, System.Text.StringBuilder args, IntPtr processSecurity,
        IntPtr threadSecurity, bool inheritHandles, int flags, IntPtr environment, string directory,
        ref StartupInfo startup, out ProcessInfo child);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")]
    static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll")]
    static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("user32.dll")]
    static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")]
    static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SwitchDesktop(IntPtr desktop);
    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool GetUserObjectInformation(IntPtr handle, int index, System.Text.StringBuilder buffer,
                                                int size, out int required);
    static EventWaitHandle ready, authorized;
    public static void Activate() { ready.Set(); }
    public static bool ReturnToWindows() { return authorized.Set(); }

    static int RunWindow(string name, bool check)
    {
        var actual = new System.Text.StringBuilder(256);
        int required;
        if (!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, actual, 512, out required)
            || actual.ToString() != name || !name.StartsWith("PhotoBooth-"))
            throw new Exception("The host window is not on the isolated desktop.");
        using (ready = EventWaitHandle.OpenExisting(name + "-ready"))
        using (authorized = EventWaitHandle.OpenExisting(name + "-exit"))
        {
            SetProcessDPIAware();
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            using (var booth = new Booth(check))
            {
                Application.Run(booth);
                return booth.Success ? 0 : 1;
            }
        }
    }

    static int Supervise(string name, IntPtr customer, bool check)
    {
        IntPtr original = GetThreadDesktop(GetCurrentThreadId());
        bool active = false;
        string exe = Application.ExecutablePath;
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-ready"))
        using (var leave = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-exit"))
        {
            do
            {
                var startup = new StartupInfo { size = Marshal.SizeOf(typeof(StartupInfo)), desktop = @"WinSta0\" + name };
                var args = new System.Text.StringBuilder("\"" + exe + "\" --window " + name + (check ? " --check" : ""));
                ProcessInfo child;
                if (!CreateProcess(exe, args, IntPtr.Zero, IntPtr.Zero, true, 0, IntPtr.Zero, null, ref startup, out child))
                    throw new System.ComponentModel.Win32Exception();
                CloseHandle(child.thread);
                try
                {
                    while (WaitForSingleObject(child.process, 200) == 258)
                    {
                        if (!check && show.WaitOne(0) && !active)
                        {
                            if (!SwitchDesktop(customer)) throw new System.ComponentModel.Win32Exception();
                            active = true;
                        }
                    }
                    int code;
                    if (!GetExitCodeProcess(child.process, out code)) throw new System.ComponentModel.Win32Exception();
                    if (!active) return code;
                    if (leave.WaitOne(0) && SwitchDesktop(original)) return 0;
                }
                finally { CloseHandle(child.process); }
                Thread.Sleep(2500);
            } while (active);
            return 1;
        }
    }

    [STAThread]
    public static int Main(string[] args)
    {
        try
        {
            if (args.Length >= 2 && args[0] == "--window") return RunWindow(args[1], args.Length == 3);
            bool check = args.Length == 1 && args[0] == "--check";
            if (!check && args.Length != 0) { Console.Error.WriteLine("Use Booth.exe [--check]"); return 1; }
            bool first;
            using (var guard = new Mutex(true, @"Local\PhotoBoothHomeDesktop", out first))
            {
                if (!first) { Console.Error.WriteLine("A booth desktop is already running."); return 1; }
                string name = "PhotoBooth-" + Guid.NewGuid().ToString("N");
                var desktop = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x01ff, IntPtr.Zero);
                if (desktop == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
                try { return Supervise(name, desktop, check); }
                finally { CloseDesktop(desktop); }
            }
        }
        catch (Exception error) { Console.Error.WriteLine(error); return 1; }
    }
}

internal sealed class Booth : Form
{
    const string Origin = "http://127.0.0.1:8000";
    const string Status = Origin + "/api/admin/kiosk/status";
    const string Lock = Origin + "/api/admin/kiosk/lock";
    readonly bool check;
    readonly WebView2 view = new WebView2();
    readonly Label message = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        ForeColor = Color.White, BackColor = Color.FromArgb(24, 28, 34), Text = "Starting photo booth…" };
    bool exitAllowed, started, checkingExit, reloading;
    public bool Success { get; private set; }

    public Booth(bool checkOnly)
    {
        check = checkOnly;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = Screen.PrimaryScreen.Bounds;
        ShowInTaskbar = false;
        TopMost = true;
        BackColor = Color.Black;
        view.CreationProperties = new CoreWebView2CreationProperties {
            UserDataFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                          "PhotoBooth", "KioskWebView"),
            IsInPrivateModeEnabled = true
        };
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Controls.Add(message);
        message.BringToFront();
        FormClosing += (s, e) => {
            if (e.CloseReason == CloseReason.WindowsShutDown) return;
            e.Cancel = !exitAllowed;
        };
        Shown += async (s, e) => {
            try { await Start(); }
            catch (Exception error) { Fail(error); }
        };
    }

    static HttpClient Client(CookieContainer cookies)
    {
        var client = new HttpClient(new HttpClientHandler {
            AllowAutoRedirect = false, UseProxy = false, CookieContainer = cookies
        }) { Timeout = TimeSpan.FromSeconds(8) };
        client.DefaultRequestHeaders.Add("X-Booth-Request", "1");
        return client;
    }

    sealed class State
    {
        public bool enabled { get; set; }
        public bool? locked { get; set; }
        public string status { get; set; }
    }
    static async Task<State> Read(HttpClient client, string url)
    {
        return new JavaScriptSerializer().Deserialize<State>(await client.GetStringAsync(url));
    }

    static async Task Relock(HttpClient client)
    {
        using (var response = await client.PostAsync(Lock, new StringContent("{}")))
            if (response.StatusCode != HttpStatusCode.NoContent) throw new Exception("Could not lock booth administration.");
    }

    static bool Local(string value)
    {
        Uri uri;
        return Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme == "http"
            && uri.Host == "127.0.0.1" && uri.Port == 8000 && uri.UserInfo.Length == 0;
    }

    async Task Start()
    {
        using (var client = Client(new CookieContainer()))
        {
            if ((await Read(client, Origin + "/api/health/ready")).status != "ready" ||
                !(await Read(client, Status)).enabled)
                throw new Exception("Start the backend with kiosk authorization enabled first.");
        }
        await view.EnsureCoreWebView2Async();
        var web = view.CoreWebView2;
        if (!web.Profile.IsInPrivateModeEnabled) throw new Exception("Private browsing is required.");
        var settings = web.Settings;
        settings.AreDevToolsEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreDefaultScriptDialogsEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.IsZoomControlEnabled = false;
        settings.IsPinchZoomEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsBuiltInErrorPageEnabled = false;
        settings.AreHostObjectsAllowed = false;
        view.AllowExternalDrop = false;
        web.NewWindowRequested += (s, e) => e.Handled = true;
        web.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
        web.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
        web.SaveAsUIShowing += (s, e) => e.Cancel = true;
        web.NavigationStarting += (s, e) => e.Cancel = !Local(e.Uri);
        web.FrameNavigationStarting += (s, e) => e.Cancel = true;
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        web.WebResourceRequested += (s, e) => {
            if (!Local(e.Request.Uri) && !e.Request.Uri.StartsWith("blob:" + Origin + "/", StringComparison.Ordinal)
                && !e.Request.Uri.StartsWith("data:image/", StringComparison.Ordinal))
                e.Response = web.Environment.CreateWebResourceResponse(null, 403, "Blocked", "");
        };
        web.DownloadStarting += (s, e) => {
            e.Handled = true;
            var download = e.DownloadOperation;
            if (!Local(download.Uri) || download.MimeType != "image/jpeg") { e.Cancel = true; return; }
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                         "PhotoBooth", "Downloads");
            Directory.CreateDirectory(folder);
            e.ResultFilePath = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".jpg");
        };
        web.WebMessageReceived += async (s, e) => {
            if (started && Local(e.Source) && e.WebMessageAsJson == "\"exit\"") await ExitIfAuthorized();
        };
        web.ProcessFailed += (s, e) => {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                Fail(new Exception("WebView process stopped."));
        };
        await web.AddScriptToExecuteOnDocumentCreatedAsync(@"
            if (location.origin === 'http://127.0.0.1:8000') {
                addEventListener('click', e => {
                    if (e.target.closest?.('input[type=file]')) e.preventDefault();
                }, true);
                addEventListener('dragstart', e => e.preventDefault(), true);
                addEventListener('DOMContentLoaded', () => {
                    const addExit = () => {
                        const bar = document.querySelector('.kiosk-maintenance');
                        if (!bar || bar.querySelector('[data-windows-exit]')) return;
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.dataset.windowsExit = 'true';
                        button.textContent = 'Return to Windows';
                        button.onclick = () => chrome.webview.postMessage('exit');
                        bar.append(button);
                    };
                    new MutationObserver(addExit).observe(document.body, {subtree:true, childList:true});
                    addExit();
                });
            }");
        await LoadBooth();
        if (check)
        {
            // A forged maintenance banner must never be sufficient to return to Windows.
            await web.ExecuteScriptAsync("document.body.insertAdjacentHTML('beforeend', '<aside class=kiosk-maintenance></aside>')");
            if (await web.ExecuteScriptAsync("!!document.querySelector('[data-windows-exit]')") != "true")
                throw new Exception("Maintenance exit button was not installed.");
            if (await Authorized() || Local("file:///C:/") || Local("http://127.0.0.1:8000.example.com/")
                || Local("https://127.0.0.1:8000/") || Local("http://127.0.0.1:8001/"))
                throw new Exception("Kiosk boundary check failed.");
            Close();
            if (IsDisposed) throw new Exception("Customer window closure was not blocked.");
            Console.WriteLine("PASS: isolated desktop, InPrivate booth, exit button, origin checks, close blocked, unauthenticated exit denied.");
            Success = exitAllowed = true;
            Close();
            return;
        }
        using (var client = Client(new CookieContainer())) await Relock(client);
        DesktopHost.Activate();
        started = true;
        Activate();
        view.Focus();
        var timer = new System.Windows.Forms.Timer { Interval = 5000 };
        timer.Tick += async (s, e) => {
            if (reloading || checkingExit) return;
            reloading = true;
            try
            {
                using (var client = Client(new CookieContainer()))
                    if ((await Read(client, Origin + "/api/health/ready")).status != "ready")
                        throw new Exception("Backend unavailable.");
                if (message.Visible) await LoadBooth();
            }
            catch
            {
                if (!IsDisposed) {
                    message.Text = "Photo booth temporarily unavailable. Retrying…";
                    message.Visible = true;
                    message.BringToFront();
                }
            }
            finally { reloading = false; }
        };
        FormClosed += (s, e) => timer.Dispose();
        timer.Start();
    }

    async Task LoadBooth()
    {
        var web = view.CoreWebView2;
        web.Navigate(Origin + "/");
        for (int i = 0; i < 60; i++)
        {
            await Task.Delay(500);
            if (IsDisposed) return;
            if (Local(web.Source) && await web.ExecuteScriptAsync("!!document.querySelector('app-root .site-header')") == "true")
            {
                message.Visible = false;
                return;
            }
        }
        throw new Exception("The Angular booth did not load.");
    }

    async Task<bool> Authorized()
    {
        var cookies = await view.CoreWebView2.CookieManager.GetCookiesAsync(Status);
        var token = cookies.SingleOrDefault(c => c.Name == "booth_admin" && c.IsHttpOnly);
        if (token == null) return false;
        var jar = new CookieContainer();
        jar.Add(new Uri(Status), new Cookie("booth_admin", token.Value, "/api/admin"));
        using (var client = Client(jar))
        {
            var state = await Read(client, Status);
            if (!state.enabled || state.locked != false) return false;
            await Relock(client);
            return true;
        }
    }

    async Task ExitIfAuthorized()
    {
        if (checkingExit) return;
        checkingExit = true;
        try
        {
            if (await Authorized() && DesktopHost.ReturnToWindows())
            {
                Success = exitAllowed = true;
                Close();
            }
        }
        catch (Exception error) { Console.Error.WriteLine(error.Message); }
        finally { checkingExit = false; }
    }

    void Fail(Exception error)
    {
        Console.Error.WriteLine(error);
        exitAllowed = true;
        Close();
    }
}
