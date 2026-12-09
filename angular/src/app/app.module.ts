import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { BrowserModule } from '@angular/platform-browser';

import { AppComponent } from './app.component';
import { ConfigurationPanelComponent } from './configuration-panel.component';
import { PeripheralPinoutDialogComponent } from './peripheral-pinout-dialog.component';

@NgModule({ declarations: [
        AppComponent,
        ConfigurationPanelComponent,
        PeripheralPinoutDialogComponent
    ],
    bootstrap: [AppComponent], imports: [BrowserModule,
        FormsModule], providers: [provideHttpClient(withInterceptorsFromDi())] })
export class AppModule { }
