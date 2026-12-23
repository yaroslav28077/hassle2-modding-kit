-- Clean original starter template for Hassle 2.0 (UE 5.8 + RE-UE4SS v4.0.0)
-- Polls the local player's active Vehicle every 50 ms and writes a single-line
-- telemetry file readable by Cohtml/Gameface JS via fetch('./custom-telemetry.txt').

local UE = require("UEHelpers")

local SCRIPT_PATH = debug.getinfo(1, "S").source:gsub("^@", ""):gsub("\\", "/")
local GAME_ROOT = SCRIPT_PATH:match("^(.*)/Binaries/Win64/") or "../.."
local OUTPUT_FILE = GAME_ROOT .. "/Content/UserInterface/Main/custom-telemetry.txt"

local function is_valid(obj)
    local ok, res = pcall(function() return obj and obj:IsValid() end)
    return ok and res
end

local function get_class_name(obj)
    local ok, res = pcall(function() return obj:GetFName():ToString() end)
    return ok and res or ""
end

local function is_vehicle(obj)
    local cls = obj:GetClass()
    local depth = 0
    while is_valid(cls) and depth < 14 do
        if get_class_name(cls) == "Vehicle" then
            return true
        end
        cls = cls:GetSuperStruct()
        depth = depth + 1
    end
    return false
end

local function safe_num(fn)
    local ok, res = pcall(fn)
    if ok and type(res) == "number" and res == res then
        return res
    end
    return 0
end

local function is_reversing(vehicle)
    local ok, rev = pcall(function()
        local vel = vehicle:GetVelocity()
        local fwd = vehicle:GetActorForwardVector()
        local along = vel.X * fwd.X + vel.Y * fwd.Y + vel.Z * fwd.Z
        local speed_sq = vel.X ^ 2 + vel.Y ^ 2 + vel.Z ^ 2
        return along < -25 and (along ^ 2) > (speed_sq * 0.36)
    end)
    return ok and rev and "R" or "-"
end

local pc, vehicle, tick_count, seq, handle = nil, nil, 0, 0, nil

local function find_vehicle()
    if not is_valid(pc) then
        pc = UE.GetPlayerController()
        if not is_valid(pc) then
            return nil
        end
    end
    local pawn = pc.Pawn
    if not is_valid(pawn) then
        return nil
    end
    if is_vehicle(pawn) then
        return pawn
    end
    local parent = pawn:GetAttachParentActor()
    if is_valid(parent) and is_vehicle(parent) then
        return parent
    end
    return nil
end

local function write_line(line)
    if not handle then
        local init = io.open(OUTPUT_FILE, "wb")
        if init then init:close() end
        handle = io.open(OUTPUT_FILE, "r+b")
    end
    if handle then
        handle:seek("set", 0)
        handle:write(string.format("%-95s\n", line))
        handle:flush()
    end
end

LoopInGameThreadWithDelay(50, function()
    tick_count = tick_count + 1
    if tick_count % 10 == 1 then
        vehicle = find_vehicle()
    end
    if not is_valid(vehicle) then
        vehicle = nil
        return
    end
    seq = seq + 1
    local rpm = safe_num(function() return vehicle:GetEngineRPM() end)
    local max_rpm = safe_num(function() return vehicle.MaxEngineRPM end)
    local gas = safe_num(function() return vehicle:GetGasPedal() end)
    local brk = safe_num(function() return vehicle:GetBrakePedal() end)
    local dir = is_reversing(vehicle)
    write_line(string.format("tel %d %.1f %.1f %.3f %.3f %s", seq, rpm, max_rpm, gas, brk, dir))
end)

print("[CustomTelemetry] started -> " .. OUTPUT_FILE .. "\n")
