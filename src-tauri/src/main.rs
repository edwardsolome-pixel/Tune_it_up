#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, PhysicalPosition};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();

                #[cfg(windows)]
                {
                    // Use the primary monitor work area so the 480x800 window sits
                    // above the taskbar instead of underneath it.
                    let mut work_area: windows_sys::Win32::Foundation::RECT =
                        unsafe { std::mem::zeroed() };
                    let ok = unsafe {
                        windows_sys::Win32::UI::WindowsAndMessaging::SystemParametersInfoW(
                            windows_sys::Win32::UI::WindowsAndMessaging::SPI_GETWORKAREA,
                            0,
                            &mut work_area as *mut _ as *mut std::ffi::c_void,
                            0,
                        )
                    };
                    if ok != 0 {
                        if let Ok(size) = window.outer_size() {
                            // Horizontally centered, bottom edge resting on the taskbar.
                            let x = work_area.left
                                + (work_area.right - work_area.left - size.width as i32) / 2;
                            let y = work_area.bottom - size.height as i32;
                            let _ = window.set_position(PhysicalPosition::new(x, y));
                        }
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}
