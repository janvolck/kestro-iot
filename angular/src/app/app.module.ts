import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { BrowserModule } from '@angular/platform-browser';

import { AppComponent } from './app.component';
import { ConfigurationPanelComponent } from './configuration-panel.component';
import { PeripheralPinoutDialogComponent } from './peripheral-pinout-dialog.component';

@NgModule({
  declarations: [
    AppComponent,
    ConfigurationPanelComponent,
    PeripheralPinoutDialogComponent
  ],
  imports: [
    BrowserModule,
    HttpClientModule,
    FormsModule
  ],
  providers: [],
  bootstrap: [AppComponent]
})
export class AppModule { }
