import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectionSnapshot, requestTransport } from "./requestTransport";
const fetchMock=vi.fn();beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal("fetch",fetchMock);fetchMock.mockReset();});afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it("bounds a stalled read without retrying a potentially saved write",async()=>{
 fetchMock.mockResolvedValue({ok:true,status:200,text:()=>new Promise(()=>{})});
 const result=requestTransport("https://api.test/save",{method:"POST"},1000).catch(error=>error);
 await vi.advanceTimersByTimeAsync(1000);expect((await result).message).toMatch(/Reload to check/);expect(fetchMock).toHaveBeenCalledTimes(1);expect(connectionSnapshot()).toMatchObject({pending:0,issue:"connection"});
});
it("distinguishes service failures from connection loss and clears a recovered connection",async()=>{
 fetchMock.mockResolvedValueOnce({ok:false,status:503,text:async()=>"unavailable"});await requestTransport("https://api.test",{},1000);expect(connectionSnapshot().issue).toBe("service");
 fetchMock.mockResolvedValueOnce({ok:true,status:200,text:async()=>"{}"});await requestTransport("https://api.test",{},1000);expect(connectionSnapshot()).toMatchObject({issue:null,pending:0});expect(connectionSnapshot().lastSuccess).toBeTypeOf("number");
});
it("does not turn deliberate cancellation into a connection failure",async()=>{
 const controller=new AbortController();fetchMock.mockImplementation((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener("abort",()=>reject(new Error("Aborted")))));
 const result=requestTransport("https://api.test",{},1000,controller.signal).catch(error=>error);controller.abort();expect((await result).name).toBe("AbortError");expect(connectionSnapshot().issue).toBeNull();expect(connectionSnapshot().pending).toBe(0);
});
