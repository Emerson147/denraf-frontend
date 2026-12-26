import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  private http = inject(HttpClient);
  private baseUrl = environment.apiUrl;

  private getHeaders(): HttpHeaders {
    // La cabecera Authorization se inyecta de forma centralizada en authInterceptor
    return new HttpHeaders({
      'Content-Type': 'application/json',
    });
  }

  private buildUrl(endpoint: string): string {
    const clean = endpoint.replace(/^\/+/, '');
    return `${this.baseUrl}/${clean}`;
  }

  private buildParams(params?: QueryParams): HttpParams {
    let httpParams = new HttpParams();
    if (!params) return httpParams;

    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        httpParams = httpParams.set(key, String(value));
      }
    });
    return httpParams;
  }

  get<T>(endpoint: string, params?: QueryParams): Observable<T> {
    return this.http.get<T>(this.buildUrl(endpoint), {
      headers: this.getHeaders(),
      params: this.buildParams(params),
    });
  }

  getBlob(endpoint: string, params?: QueryParams): Observable<Blob> {
    return this.http.get(this.buildUrl(endpoint), {
      params: this.buildParams(params),
      responseType: 'blob',
    });
  }

  post<T>(endpoint: string, body: unknown): Observable<T> {
    return this.http.post<T>(this.buildUrl(endpoint), body, {
      headers: this.getHeaders(),
    });
  }

  put<T>(endpoint: string, body: unknown): Observable<T> {
    return this.http.put<T>(this.buildUrl(endpoint), body, {
      headers: this.getHeaders(),
    });
  }

  patch<T>(endpoint: string, body: unknown): Observable<T> {
    return this.http.patch<T>(this.buildUrl(endpoint), body, {
      headers: this.getHeaders(),
    });
  }

  delete<T>(endpoint: string): Observable<T> {
    return this.http.delete<T>(this.buildUrl(endpoint), {
      headers: this.getHeaders(),
    });
  }
}